// Asks for the Brevo API key (typing is hidden), checks it with Brevo, shows which senders are verified,
// and writes BREVO_API_KEY (and BREVO_SENDER) into basil-brass/.env. The key never appears on screen.
//   node scripts/set-brevo.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { execSync } from 'node:child_process';

const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(question); else rl.output.write('*'); };
    rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
  });
}

// --clipboard: read the key straight from the Windows clipboard (never printed).
const key = (process.argv.includes('--clipboard')
  ? execSync('powershell -NoProfile -Command Get-Clipboard', { encoding: 'utf8' })
  : await ask('Brevo API key, starts with xkeysib- (hidden): ', true)).replace(/\s+/g, '');
if (!key.startsWith('xkeysib-')) {
  console.log('\nThat does not look like a Brevo API key (it should start with "xkeysib-"). Nothing was saved.');
  process.exit(1);
}
const api = (p) => fetch(`https://api.brevo.com/v3${p}`, { headers: { 'api-key': key, accept: 'application/json' } }).then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }));

process.stdout.write('Checking the key with Brevo... ');
const acct = await api('/account');
if (!acct.ok) {
  console.log(`REJECTED (${acct.status}: ${acct.data.message || acct.data.code || 'unknown'}). Nothing was saved.`);
  process.exit(1);
}
console.log(`OK. Account: ${acct.data.email}. Plan: ${(acct.data.plan || []).map((p) => `${p.type} (${p.credits ?? '?'} ${p.creditsType || 'credits'})`).join(', ') || 'unknown'}`);

const senders = await api('/senders');
const list = senders.data.senders || [];
console.log('Senders in Brevo:');
for (const s of list) console.log(`  ${s.active ? 'VERIFIED  ' : 'NOT VERIFIED'}  ${s.email}`);
const env0 = fs.readFileSync(envPath, 'utf8');
const gmail = (env0.match(/^GMAIL_USER=(.*)$/m)?.[1] || '').trim().toLowerCase();
const pick = list.find((s) => s.active && s.email.toLowerCase() === gmail) || list.find((s) => s.active);
if (!pick) {
  console.log('\nNo VERIFIED sender yet. In Brevo: Settings > Senders, domains, IPs > Senders > add/verify ' + (gmail || 'your address') + ', then run this again. Nothing was saved.');
  process.exit(1);
}

let env = env0;
const set = (k, v) => { env = new RegExp(`^${k}=.*$`, 'm').test(env) ? env.replace(new RegExp(`^${k}=.*$`, 'm'), `${k}=${v}`) : env.replace(/\n?$/, '\n') + `${k}=${v}\n`; };
set('BREVO_API_KEY', key);
set('BREVO_SENDER', pick.email);
fs.writeFileSync(envPath, env);
console.log(`\nSaved to ${envPath}. Emails will be sent from ${pick.email}. You can close this tab and tell Claude it worked.`);
