import type { IEmailService } from '../../domain/services/IEmailService';
import { prisma } from '../../infrastructure/prisma';
import type { PrismaTransactionClient } from '../../utils/transaction';
import type { RenderedEmail } from './templates';

const MAX_ATTEMPTS = 5;

export interface QueueEmailInput {
  to: string;
  template: string;
  email: RenderedEmail;
  refType?: string;
  refId?: string;
}

/**
 * Transactional outbox for email. Callers write the rendered email inside
 * their own transaction (so it exists only if the decision committed), then
 * call `dispatch` after commit. Anything not sent (mail server down, crash
 * between commit and send) is picked up by `retryDue`.
 */
export class EmailOutbox {
  constructor(private readonly mailer: IEmailService) {}

  async queue(input: QueueEmailInput, tx?: PrismaTransactionClient): Promise<string> {
    const row = await (tx ?? prisma).emailLog.create({
      data: {
        to: input.to,
        template: input.template,
        subject: input.email.subject,
        html: input.email.html,
        text: input.email.text,
        refType: input.refType ?? null,
        refId: input.refId ?? null,
      },
      select: { id: true },
    });
    return row.id;
  }

  /** Sends the given queued emails; never throws. */
  async dispatch(ids: string[]): Promise<void> {
    for (const id of ids) {
      await this.sendOne(id).catch(() => {});
    }
  }

  /** Queues and sends one email outside any transaction. */
  async send(input: QueueEmailInput): Promise<void> {
    const id = await this.queue(input);
    await this.dispatch([id]);
  }

  /** Resends queued and failed emails; returns how many were attempted. */
  async retryDue(now: Date = new Date()): Promise<number> {
    const due = await prisma.emailLog.findMany({
      where: {
        status: { in: ['QUEUED', 'FAILED'] },
        attempts: { lt: MAX_ATTEMPTS },
        createdAt: { lte: new Date(now.getTime() - 60_000) },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
      select: { id: true },
    });
    await this.dispatch(due.map((r) => r.id));
    return due.length;
  }

  private async sendOne(id: string): Promise<void> {
    // Claim: only one sender handles an attempt.
    const claimed = await prisma.emailLog.updateMany({
      where: { id, status: { in: ['QUEUED', 'FAILED'] }, attempts: { lt: MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 }, status: 'QUEUED' },
    });
    if (claimed.count === 0) return;
    const row = await prisma.emailLog.findUniqueOrThrow({ where: { id } });

    if (!this.mailer.isConfigured()) {
      await prisma.emailLog.update({
        where: { id },
        data: { status: 'SKIPPED', error: 'Email is not configured (BREVO_API_KEY or SMTP_* settings)' },
      });
      return;
    }
    try {
      await this.mailer.sendMail({ to: row.to, subject: row.subject, html: row.html, text: row.text });
      await prisma.emailLog.update({ where: { id }, data: { status: 'SENT', sentAt: new Date(), error: null } });
    } catch (err) {
      await prisma.emailLog.update({
        where: { id },
        data: { status: 'FAILED', error: (err instanceof Error ? err.message : String(err)).slice(0, 500) },
      });
    }
  }
}
