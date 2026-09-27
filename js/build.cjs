/**
 * AI之王脚本 构建脚本
 * 用途：把本目录下的源码混淆加密后输出到 AI之王管理器的脚本目录
 *
 * 用法（在工作空间根目录执行）：
 *   NODE_PATH=C:/Users/ZYY/.workbuddy/binaries/node/workspace/node_modules \
 *     C:/Users/ZYY/.workbuddy/binaries/node/versions/22.22.2-3/node.exe js/build.cjs
 *
 * 流程：
 *   1. 读取 js/AI之王一键消耗助手.js（唯一源码，以后只改这个文件）
 *   2. 提取 UserScript 头部（==UserScript== ... ==/UserScript==）原样保留，
 *      AI之王管理器靠头部解析脚本名称/版本，不能混淆
 *   3. 其余代码用 javascript-obfuscator 混淆
 *   4. 头部 + 混淆代码写回 D:\咸鱼之王\JS\app可用\AI之王一键消耗助手v1.0.js
 */
const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const SRC = path.join(__dirname, 'AI之王一键消耗助手.js');
const OUT = 'D:/咸鱼之王/JS/app可用/AI之王一键消耗助手v1.0.js';

const HEADER_RE = /\/\/\s*==UserScript==[\s\S]*?\/\/\s*==\/UserScript==\s*/;

const src = fs.readFileSync(SRC, 'utf8');
const m = src.match(HEADER_RE);
if (!m) throw new Error('未找到 UserScript 头部（==UserScript== ... ==/UserScript==）');
const header = m[0];
const body = src.slice(header.length);

const result = JavaScriptObfuscator.obfuscate(body, {
  // 保护强度：中高。以下选项在"能正常注入游戏"的前提下尽量难读
  compact: true,
  controlFlowFlattening: true,          // 控制流扁平化
  controlFlowFlatteningThreshold: 0.6,
  deadCodeInjection: true,              // 死代码注入
  deadCodeInjectionThreshold: 0.4,
  stringArray: true,                    // 字符串数组化
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 1,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayWrappersCount: 2,
  stringArrayWrappersType: 'function',
  splitStrings: true,                   // 字符串切分
  splitStringsChunkLength: 8,
  identifierNamesGenerator: 'hexadecimal',
  selfDefending: true,                  // 自我保护：格式化后失效
  disableConsoleOutput: false,          // 不能关 console，脚本日志面板依赖它
  unicodeEscapeSequence: false,
  renameGlobals: false,                 // 全局函数不重命名，避免与游戏环境冲突
  reservedNames: ['window', 'document', 'ws', 'g_utils', 'GM_.*'],
  transformObjectKeys: false,
});

const output = header + '\n' + result.getObfuscatedCode() + '\n';
fs.writeFileSync(OUT, output, 'utf8');
console.log(`✅ 混淆完成: ${OUT}`);
console.log(`   源码:   ${SRC} (${(src.length / 1024).toFixed(1)} KB)`);
console.log(`   产出:   ${(output.length / 1024).toFixed(1)} KB`);
