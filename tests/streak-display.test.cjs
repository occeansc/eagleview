const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const moduleTypes = {exports:{}}
new Function('module','exports',ts.transpileModule(fs.readFileSync('lib/types.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(moduleTypes,moduleTypes.exports)
const {formatStreak,STREAK_DISPLAY_CAP} = moduleTypes.exports

test('display cap boundaries preserve actual stored streaks',()=>{
  assert.equal(STREAK_DISPLAY_CAP,500)
  for(const [input,expected] of [[5,'5'],[499,'499'],[500,'500'],[501,'500+'],[1565,'500+']]) assert.equal(formatStreak(input),expected)
})
test('invalid streaks never masquerade as capped valid counts',()=>{
  for(const input of [null,undefined,NaN,Infinity,-Infinity,-1]) assert.equal(formatStreak(input),'—')
})
