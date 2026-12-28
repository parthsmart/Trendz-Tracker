/**
 * Trendz Tracker - sending email through a Gmail account (api/_gmail.js)
 *
 * Used while there is no domain of our own: Resend's test sender only delivers to the
 * Resend account owner. Active when GMAIL_USER and GMAIL_APP_PASSWORD are both set;
 * otherwise the callers keep using Resend. Talks SMTP over TLS with Node built-ins,
 * so no npm package is needed.
 * Errors carry only the step and the reply code, never the password or an address.
 */

import tls from 'node:tls';
import crypto from 'node:crypto';

const HOST = 'smtp.gmail.com';
const PORT = 465;
const TIMEOUT_MS = 15000;
const PLACEHOLDER = /^(your[-_]|<|changeme|todo|xxx)/i;
const ADDRESS = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+$/;

/** { user, pass, from } or null when Gmail sending is not set up. */
export function getGmailConfig(env = process.env) {
  const user = String(env.GMAIL_USER || '').trim();
  // Google shows the app password in four groups; the spaces are not part of it.
  const pass = String(env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (!ADDRESS.test(user) || !pass || PLACEHOLDER.test(pass)) return null;
  return { user, pass, from: `Trendz Tracker <${user}>` };
}

const b64 = (value) => Buffer.from(String(value ?? ''), 'utf8').toString('base64');
const wrapped = (value) => (b64(value).match(/.{1,76}/g) || []).join('\r\n');

/** Header text: plain ASCII as is, anything else as RFC 2047 words of at most 75 characters. */
function encodeHeader(value) {
  const text = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7e]*$/.test(text) && text.length <= 200 && !text.includes('=?')) return text;
  const words = [];
  let part = '';
  for (const char of text) {
    if (Buffer.byteLength(part + char) > 45) {
      words.push(part);
      part = '';
    }
    part += char;
  }
  words.push(part);
  return words.map((w) => `=?UTF-8?B?${b64(w)}?=`).join('\r\n ');
}

/** The full message (headers, plain text and HTML) ready for the DATA step. */
export function buildMimeMessage({ from, to, subject, html, text }, now = new Date()) {
  const boundary = `trendz-${crypto.randomUUID()}`;
  const part = (type, body) => [`--${boundary}`, `Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', wrapped(body)];
  return [
    `From: ${from}`,
    `To: ${to.join(',\r\n ')}`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@trendz-tracker>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    ...part('text/plain', text),
    ...part('text/html', html),
    `--${boundary}--`,
  ].join('\r\n');
}

const defaultConnect = () => tls.connect({ host: HOST, port: PORT, servername: HOST });

/**
 * Sends one email. `gmail` comes from getGmailConfig. Resolves once Gmail has accepted the
 * message for every recipient. `connect` returns the socket and is replaced in tests.
 */
export async function sendViaGmail({ gmail, to, subject, html, text }, connect = defaultConnect) {
  const recipients = (Array.isArray(to) ? to : String(to || '').split(',')).map((a) => String(a).trim()).filter(Boolean);
  if (!recipients.length || !recipients.every((a) => ADDRESS.test(a))) {
    throw new Error('Gmail error (a recipient address is not valid)');
  }
  const message = buildMimeMessage({ from: gmail.from, to: recipients, subject, html, text });

  const socket = connect();
  let buffer = '';
  let failure = null;
  let wake = () => {};
  const fail = (reason) => {
    failure ||= new Error(`Gmail error (${reason})`);
    wake();
  };
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    buffer += chunk;
    wake();
  });
  socket.on('error', () => fail('could not connect'));
  socket.on('close', () => fail('connection closed early'));
  const timer = setTimeout(() => fail('no answer in time'), TIMEOUT_MS);

  // A reply can span lines: "250-..." continues, "250 ..." is the last one.
  const reply = async () => {
    for (;;) {
      const done = buffer.match(/^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\r?\n/);
      if (done) {
        buffer = buffer.slice(done[0].length);
        return Number(done[1]);
      }
      if (failure) throw failure;
      await new Promise((resolve) => {
        wake = resolve;
      });
    }
  };
  const step = async (name, line, expected) => {
    if (line !== null) socket.write(`${line}\r\n`);
    const code = await reply();
    if (code !== expected) {
      if (name === 'sign-in') throw new Error(`Gmail error (sign-in refused, ${code}: check GMAIL_USER and GMAIL_APP_PASSWORD)`);
      throw new Error(`Gmail error (${name} refused, ${code})`);
    }
  };

  try {
    await step('connection', null, 220);
    await step('greeting', 'EHLO trendz-tracker', 250);
    await step('sign-in', `AUTH PLAIN ${b64(`\0${gmail.user}\0${gmail.pass}`)}`, 235);
    await step('sender', `MAIL FROM:<${gmail.user}>`, 250);
    for (const address of recipients) await step('recipient', `RCPT TO:<${address}>`, 250);
    await step('message', 'DATA', 354);
    // The bodies are base64 and no header starts with a dot, so no dot-stuffing is needed.
    await step('message', `${message}\r\n.`, 250);
    socket.write('QUIT\r\n');
    return true;
  } finally {
    clearTimeout(timer);
    socket.end();
  }
}
