import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [source] = process.argv.slice(2);
if (!source) throw new Error('Berikan path apps-script/Index.html.');
const input = await readFile(source, 'utf8');
const original = '  function rawGas(fn,...args){return new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(e=>reject(new Error(e.message||e)))[fn](...args));}';
if (input.split(original).length !== 2) throw new Error('Titik transport UI Apps Script berubah.');
const output = input.replace(original, `  async function rawGas(fn,...args){
    const response=await fetch('/api/operations',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fn,args}),
      signal:AbortSignal.timeout(55000)
    });
    const result=await response.json().catch(()=>null);
    if(!response.ok||!result?.ok)throw new Error(result?.error||'Aplikasi operasional sementara tidak tersedia.');
    return result.value;
  }`).replace(/^.*data-page="history".*\r?\n/gm, '').replace(/^[\t ]+$/gm, '')
  .replaceAll('rawGas', 'requestOperations')
  .replace('Gunakan ID user yang telah didaftarkan.', 'Masukkan kode akses operasional.')
  .replace('>ID User</label>', '>Kode akses</label>')
  .replace('name="dailyActivityUserId" inputmode="numeric" autocomplete="off"', 'name="operationsAccessCode" type="password" autocomplete="current-password"')
  .replace(/^  function planInboundUpdateLink\(\).*\r?\n/m, '')
  .replace(/\$\{inbound\?\x60<a class="plan-source-link"[^\n]+?<\/a>\x60:''\}/, '')
  .replace("S.dc=S.boot.scopeDc;S.date=S.boot.today;applyRole();", "S.dc=S.boot.scopeDc;S.date=S.boot.today;document.title=S.boot.demo?'Data contoh · Daily Activity':'Daily Activity';applyRole();if(S.boot.demo){document.querySelector('#sideDc').textContent+=' · Data contoh';document.querySelector('#mobileBar').setAttribute('aria-label','Data contoh');}");
const directory = new URL('../public/operations/', import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL('index.html', directory), output);
