export interface SendMailInput {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
}

export interface IEmailService {
  sendMail(input: SendMailInput): Promise<void>;
  /** False when no mail server is set up: sendMail then does nothing. */
  isConfigured(): boolean;
}
