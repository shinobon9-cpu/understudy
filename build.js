const fs = require('fs'), r = f => fs.readFileSync(__dirname + '/src/' + f, 'utf8').trim();
let h = r('page.html'); for (const [k, f] of [['/*CSS*/', 'app.css'], ['/*CORE*/', 'core.js'], ['/*SOUND*/', 'sound.js'], ['/*APP*/', 'app.js']]) h = h.replace(k, () => r(f));
fs.writeFileSync(__dirname + '/index.html', h); console.log(h.length);
