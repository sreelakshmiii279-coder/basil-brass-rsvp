// Asks for the Gmail address and app password (typing is hidden), writes them into basil-brass/.env, and tests the login.
//   node scripts/set-gmail.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import nodemailer from 'nodemailer';

const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(question); else rl.output.write('*'); };
    }
    rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
  });
}

const user = (await ask('Gmail address [asree5729@gmail.com]: ')) || 'asree5729@gmail.com';
const pass = (await ask('16-letter app password (hidden): ', true)).replace(/\s+/g, '');
if (!/^[a-z]{16}$/i.test(pass)) {
  console.log(`\nThat is ${pass.length} characters. An app password is exactly 16 letters (no numbers or symbols). Nothing was saved.`);
  process.exit(1);
}

process.stdout.write('Testing the login with Google... ');
try {
  await nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } }).verify();
} catch (e) {
  console.log('REJECTED.\n' + e.message.split('\n')[0]);
  console.log('Nothing was saved. Make sure the app password was created while signed in as ' + user + '.');
  process.exit(1);
}
let env = fs.readFileSync(envPath, 'utf8');
const set = (k, v) => { env = new RegExp(`^${k}=.*$`, 'm').test(env) ? env.replace(new RegExp(`^${k}=.*$`, 'm'), `${k}=${v}`) : env + `\n${k}=${v}\n`; };
set('GMAIL_USER', user);
set('GMAIL_APP_PASSWORD', pass);
fs.writeFileSync(envPath, env);
console.log('OK. Saved to ' + envPath + '. You can close this tab and tell Claude it worked.');
