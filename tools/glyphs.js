#!/usr/bin/env node
'use strict';
// Turn the starter's font table (JavaScript in a page) into plain data for the player build.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const vendor = path.resolve(__dirname, '../vendor/starter');
const match = /const G = (\{[\s\S]*?\n  \});/.exec(fs.readFileSync(path.join(vendor, 'index.html'), 'utf8'));
if (!match) throw new Error('The starter font table was not found');
const glyphs = vm.runInNewContext('(' + match[1] + ')');
fs.writeFileSync(path.join(vendor, 'glyphs.json'), JSON.stringify(glyphs) + '\n');
console.log('ok glyphs.json written, ' + Object.keys(glyphs).length + ' glyphs');
