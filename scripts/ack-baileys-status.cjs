const { readFileSync, writeFileSync } = require('node:fs');

const version = require('baileys/package.json').version;
if (version !== '7.0.0-rc.9') {
  throw new Error(`[BaileysStatus] Review the Status acknowledgement patch for Baileys ${version}`);
}

const sourcePath = require.resolve('baileys/lib/Socket/messages-recv.js');
const original = readFileSync(sourcePath, 'utf8');
const newline = original.includes('\r\n') ? '\r\n' : '\n';
const replacements = [
  [
    '    const makeOfflineNodeProcessor = () => {',
    [
      '    const handleStatus = async (node) => {',
      '        try {',
      '            await sendMessageAck(node);',
      '        }',
      '        catch (error) {',
      "            onUnexpectedError(error, 'acking status stanza');",
      '        }',
      '    };',
      '    const makeOfflineNodeProcessor = () => {',
    ].join(newline),
  ],
  [
    "            ['notification', handleNotification]",
    ["            ['notification', handleNotification],", "            ['status', handleStatus]"].join(newline),
  ],
  [
    "    ws.on('CB:ack,class:message', (node) => {",
    [
      "    ws.on('CB:status', async (node) => {",
      "        await processNode('status', node, 'acking status stanza', handleStatus);",
      '    });',
      "    ws.on('CB:ack,class:message', (node) => {",
    ].join(newline),
  ],
];

let updated = original;
for (const [before, after] of replacements) {
  if (updated.includes(after)) continue;
  if (updated.split(before).length !== 2) {
    throw new Error('[BaileysStatus] Unexpected messages-recv.js layout');
  }
  updated = updated.replace(before, after);
}

if (updated !== original) writeFileSync(sourcePath, updated);
