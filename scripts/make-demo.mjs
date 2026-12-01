// Builds the two Excel files used in the demo video. Guests are plus-addresses of the app's own Gmail,
// so every email lands in one inbox you can show on screen.
//   node --env-file=.env scripts/make-demo.mjs
import fs from 'node:fs';
import { makeXlsx } from '../tests/fixtures.js';
const box = (process.env.DEMO_INBOX || process.env.GMAIL_USER).trim().split('@');
const a = (tag) => `${box[0]}+${tag}@${box[1]}`;
const good = await makeXlsx({
  guests: [
    ['G001', 'Neha Joshi', a('neha'), 'Yes'],
    ['G002', 'Rahul Mehta', a('rahul'), 'No'],
    ['G003', 'Priya Nair', a('priya'), 'No'],
    ['G004', 'Arjun Rao', a('arjun'), 'Yes'],
    ['G005', 'Kavya Iyer', a('kavya'), 'No'],
  ],
  event: [['EV-DEMO', 'Client Dinner (demo)', 4, `${box[0]}@${box[1]}`, 2, 6]],
});
// Host email present (so the host is emailed the problems), but three inputs are missing or wrong.
const bad = await makeXlsx({
  guests: [['G001', 'Neha Joshi', a('neha'), 'Yes'], ['G002', 'Rahul Mehta', '', 'No'], ['G003', 'Priya Nair', 'priya.example', 'No']],
  event: [['EV-BAD', 'Broken file (demo)', '', `${box[0]}@${box[1]}`, 2, 6]],
});
fs.writeFileSync(new URL('../demo/1_bad_file.xlsx', import.meta.url), bad);
fs.writeFileSync(new URL('../demo/2_demo_event.xlsx', import.meta.url), good);
console.log('demo/1_bad_file.xlsx and demo/2_demo_event.xlsx written');
