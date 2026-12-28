export type Message = { to: string; subject: string; text: string };
export type Send = (message: Message) => Promise<void>;

/** Shows the message in the server's window. Nothing is sent. */
export const printMail: Send = async ({ to, subject, text }) => {
  console.log(`\n--- Email, not sent ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n-----------------------\n`);
};
