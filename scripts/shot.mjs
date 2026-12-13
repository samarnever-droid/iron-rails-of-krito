import { chromium } from '@playwright/test';

const out = process.argv[2] ?? '/tmp/shots';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
await p.goto('http://127.0.0.1:4173/');
await p.waitForTimeout(12000);
await p.screenshot({ path: `${out}-title.png` });
await p.getByRole('button',{name:/chapter|select|continue/i}).first().click().catch((e) => errs.push('no chapter btn ' + e.message));
await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}-chapters.png` });
await p.goto('http://127.0.0.1:4173/?autostart=1&chapter=scene_1a_krito_feast');
await p.waitForTimeout(15000);
await p.screenshot({ path: `${out}-scene1a.png` });
console.log(JSON.stringify(errs, null, 1));
await b.close();
