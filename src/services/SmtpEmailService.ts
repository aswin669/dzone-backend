import nodemailer, { type Transporter } from 'nodemailer';

import type {
  IEmailService,
  SendMailInput,
} from '../domain/services/IEmailService';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export class SmtpEmailService implements IEmailService {
  private readonly transporter: Transporter | null;
  private readonly fromAddress: string;

  constructor(config?: SmtpConfig | null) {
    if (config && config.host && config.user && config.pass) {
      this.transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        // The defaults wait two minutes when the port is blocked.
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
        auth: {
          user: config.user,
          pass: config.pass,
        },
      });
      this.fromAddress = config.from || config.user;
    } else {
      this.transporter = null;
      this.fromAddress = 'no-reply@dzone.local';
    }
  }

  isConfigured(): boolean {
    return this.transporter !== null;
  }

  async sendMail(input: SendMailInput): Promise<void> {
    if (!this.transporter) {
      return;
    }

    await this.transporter.sendMail({
      from: this.fromAddress,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });
  }
}
