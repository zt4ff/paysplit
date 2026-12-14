declare module "nodemailer" {
  type Mail = {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  };

  type TransportOptions = {
    host: string;
    port: number;
    secure: boolean;
    auth: { user: string; pass: string };
  };

  export function createTransport(options: TransportOptions): {
    sendMail(message: Mail): Promise<unknown>;
  };
}
