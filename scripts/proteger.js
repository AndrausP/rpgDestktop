// Prepara a cópia "protegida" do app que o electron-builder empacota (dist-protegido/app).
//   main.js, preload.js, src/**  → JS ofuscado (CommonJS, alvo node)
//   renderer/js/**               → JS ofuscado (módulos ES, alvo browser)
//   *.json                       → minificado
//   o resto (html, css, imagens, áudio, fontes) → copiado como está
// Os arquivos-fonte do projeto NÃO são alterados. Uso: node scripts/proteger.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const JavaScriptObfuscator = require('javascript-obfuscator');

const RAIZ = path.resolve(__dirname, '..');
const RAIZ_SAIDA = process.env.DIST_PROTEGIDO || path.join(RAIZ, 'dist-protegido');
const SAIDA = path.join(RAIZ_SAIDA, 'app');

// o que entra no pacote
const ENTRADAS = ['main.js', 'preload.js', 'src', 'renderer'];

// CSP do renderer é "script-src 'self'" → nada de selfDefending/debugProtection (usam Function/eval)
const BASE = {
  compact: true,
  simplify: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false, // mantém exports/imports e nomes de módulo
  renameProperties: false, // mantém canais IPC, chaves de JSON e API do preload
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.4,
  numbersToExpressions: true,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.75,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayWrappersCount: 1,
  splitStrings: false,
  deadCodeInjection: false,
  selfDefending: false,
  debugProtection: false,
  disableConsoleOutput: false,
  unicodeEscapeSequence: false,
};
const OPCOES = {
  main: { ...BASE, target: 'node', sourceType: 'script' },
  renderer: { ...BASE, target: 'browser', sourceType: 'module' },
};

function ofuscar(arquivoOrigem, arquivoDestino, perfil) {
  const codigo = fs.readFileSync(arquivoOrigem, 'utf8');
  const out = JavaScriptObfuscator.obfuscate(codigo, OPCOES[perfil]).getObfuscatedCode();
  fs.writeFileSync(arquivoDestino, out);
}

function checarSintaxe(arquivo, modulo) {
  // node --check só trata como módulo se a extensão for .mjs
  let alvo = arquivo;
  if (modulo) {
    alvo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'proteger-')), 'check.mjs');
    fs.copyFileSync(arquivo, alvo);
  }
  const r = spawnSync(process.execPath, ['--check', alvo], { encoding: 'utf8' });
  if (modulo) fs.rmSync(path.dirname(alvo), { recursive: true, force: true });
  if (r.status !== 0) throw new Error(`sintaxe inválida após ofuscar ${path.relative(SAIDA, arquivo)}:\n${r.stderr}`);
}

const contagem = { js: 0, json: 0, outros: 0 };

function processar(origem, destino, perfil) {
  const st = fs.statSync(origem);
  if (st.isDirectory()) {
    fs.mkdirSync(destino, { recursive: true });
    for (const nome of fs.readdirSync(origem)) {
      processar(path.join(origem, nome), path.join(destino, nome), perfil);
    }
    return;
  }
  const ext = path.extname(origem).toLowerCase();
  if (ext === '.js') {
    ofuscar(origem, destino, perfil);
    checarSintaxe(destino, perfil === 'renderer');
    contagem.js++;
  } else if (ext === '.json') {
    fs.writeFileSync(destino, JSON.stringify(JSON.parse(fs.readFileSync(origem, 'utf8'))));
    contagem.json++;
  } else {
    fs.copyFileSync(origem, destino);
    contagem.outros++;
  }
}

const t0 = Date.now();
fs.rmSync(RAIZ_SAIDA, { recursive: true, force: true });
fs.mkdirSync(SAIDA, { recursive: true });

for (const e of ENTRADAS) {
  processar(path.join(RAIZ, e), path.join(SAIDA, e), e === 'renderer' ? 'renderer' : 'main');
}

// package.json enxuto: sem scripts, devDependencies nem bloco "build"
const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
const enxuto = {
  name: pkg.name,
  productName: pkg.productName,
  version: pkg.version,
  description: pkg.description,
  main: pkg.main,
  author: pkg.author,
  license: pkg.license,
};
fs.writeFileSync(path.join(SAIDA, 'package.json'), JSON.stringify(enxuto, null, 2));

console.log(`[proteger] ${contagem.js} JS ofuscados, ${contagem.json} JSON minificados, ${contagem.outros} arquivos copiados em ${((Date.now() - t0) / 1000).toFixed(1)}s → ${path.relative(RAIZ, SAIDA)}`);
