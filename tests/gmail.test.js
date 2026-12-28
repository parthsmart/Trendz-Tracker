import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { buildMimeMessage, getGmailConfig, sendViaGmail } from '../api/_gmail.js';
import { getEmailReportConfig } from '../api/_configHelper.js';
import { getFeeEmailConfig } from '../api/_feeEmail.js';

const ENV = { GMAIL_USER: 'sender@example.com', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop' };
const gmail = getGmailConfig(ENV);
const mail = { subject: 'Fee payment · ₹1,200', text: 'Plain ₹', html: '<p>Rich ₹</p>' };

/** A small SMTP server; `answers` overrides the reply to a command. */
async function withServer(answers, run) {
  const seen = [];
  const server = net.createServer((socket) => {
    let inData = false;
    let buffer = '';
    socket.on('error', () => {});
    socket.write('220 ready\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (;;) {
        const end = buffer.indexOf(inData ? '\r\n.\r\n' : '\r\n');
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + (inData ? 5 : 2));
        seen.push(line);
        if (inData) {
          inData = false;
          socket.write('250 accepted\r\n');
          continue;
        }
        const verb = line.split(' ')[0];
        const answer = answers[verb] || { EHLO: '250-hello\r\n250 AUTH PLAIN', AUTH: '235 ok', DATA: '354 go', QUIT: '221 bye' }[verb] || '250 ok';
        inData = answer.startsWith('354');
        socket.write(`${answer}\r\n`);
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(() => net.connect(server.address().port, '127.0.0.1'), seen);
  } finally {
    server.close();
  }
}

describe('Gmail sending', () => {
  it('is on only when both settings are there, and wins over Resend', () => {
    assert.equal(getGmailConfig({}), null);
    assert.equal(getGmailConfig({ GMAIL_USER: 'sender@example.com' }), null);
    assert.equal(getGmailConfig({ GMAIL_USER: 'not an address', GMAIL_APP_PASSWORD: 'x' }), null);
    assert.equal(gmail.pass, 'abcdefghijklmnop');

    const report = getEmailReportConfig({ ...ENV, REPORT_TO_EMAIL: 'owner@example.com', REPORT_FROM_EMAIL: 'R <r@example.org>' });
    assert.equal(report.gmail.user, 'sender@example.com');
    assert.equal(report.fromEmail, 'Trendz Tracker <sender@example.com>');
    assert.equal(getFeeEmailConfig({ ...ENV, RESEND_API_KEY: 're_x' }).gmail.user, 'sender@example.com');
  });

  it('signs in and sends one message to every recipient', async () => {
    await withServer({}, async (connect, seen) => {
      assert.equal(await sendViaGmail({ gmail, to: ['a@example.com', 'b@example.com'], ...mail }, connect), true);
      assert.equal(Buffer.from(seen[1].split(' ')[2], 'base64').toString(), '\0sender@example.com\0abcdefghijklmnop');
      assert.deepEqual(seen.slice(2, 6), ['MAIL FROM:<sender@example.com>', 'RCPT TO:<a@example.com>', 'RCPT TO:<b@example.com>', 'DATA']);
      assert.match(seen[6], /^From: Trendz Tracker <sender@example\.com>/);
    });
  });

  it('builds a message with readable subject, text and HTML, and no header injection', () => {
    const raw = buildMimeMessage({ from: gmail.from, to: ['a@example.com'], ...mail, subject: `${mail.subject}\r\nBcc: x@example.com` });
    const subject = raw.match(/Subject: ((?:.*\r\n )*.*)/)[1].split('\r\n ')
      .map((w) => Buffer.from(w.replace(/^=\?UTF-8\?B\?|\?=$/g, ''), 'base64').toString()).join('');
    assert.equal(subject, 'Fee payment · ₹1,200 Bcc: x@example.com');
    assert.doesNotMatch(raw, /^Bcc:/m);
    assert.ok(raw.includes(Buffer.from(mail.text).toString('base64')));
    assert.ok(raw.includes(Buffer.from(mail.html).toString('base64')));
  });

  it('reports a refused sign-in or recipient without the password or address', async () => {
    await withServer({ AUTH: '535-5.7.8 bad\r\n535 5.7.8 credentials' }, async (connect) => {
      await assert.rejects(sendViaGmail({ gmail, to: ['a@example.com'], ...mail }, connect), (err) => {
        assert.match(err.message, /sign-in refused, 535/);
        assert.doesNotMatch(err.message, /abcdefgh|example\.com/);
        return true;
      });
    });
    await withServer({ RCPT: '550 no such user' }, async (connect, seen) => {
      await assert.rejects(sendViaGmail({ gmail, to: ['a@example.com'], ...mail }, connect), /recipient refused, 550/);
      assert.ok(!seen.includes('DATA'));
    });
  });

  it('rejects a bad address before connecting, and a dropped connection', async () => {
    const never = () => assert.fail('no connection');
    await assert.rejects(sendViaGmail({ gmail, to: ['a@example.com>\r\nRCPT TO:<b@example.com'], ...mail }, never), /not valid/);
    const server = net.createServer((s) => s.destroy());
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await assert.rejects(
      sendViaGmail({ gmail, to: ['a@example.com'], ...mail }, () => net.connect(server.address().port, '127.0.0.1')),
      /connection closed early|could not connect/
    );
    server.close();
  });
});
