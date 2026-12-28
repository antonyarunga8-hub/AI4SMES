import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

export type Message = { to: string; subject: string; text: string };
export type Send = (message: Message) => Promise<void>;

/** Shows the message in the server's window. Nothing is sent. */
export const printMail: Send = async ({ to, subject, text }) => {
  console.log(`\n--- Email, not sent ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n-----------------------\n`);
};

/** Sends real email through Resend. Errors never contain the message, because it holds a private link. */
export function resend(key: string, from: string, { url = 'https://api.resend.com/emails', pause = 1000 } = {}): Send {
  return async ({ to, subject, text }) => {
    const headers = {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      'idempotency-key': randomUUID() // so that a second attempt cannot send the email twice
    };
    let problem = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await wait(pause * attempt);
      try {
        const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ from, to: [to], subject, text }), signal: AbortSignal.timeout(10000) });
        await response.body?.cancel();
        if (response.ok) return;
        problem = `the email service answered ${response.status}`;
        if (response.status !== 429 && response.status < 500) break;
      } catch {
        problem = 'the email service could not be reached';
      }
    }
    throw new Error(problem);
  };
}
