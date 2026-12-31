// Prints multiple-choice reading, vocabulary and grammar items from the bank for evals/generation.py. Run "npm run build:api" first.
import bankModule from '../dist-api/api/bank/index.js'

console.log(JSON.stringify(bankModule.bank
  .filter(item => item.kind === 'choice' && ['reading', 'vocabulary', 'grammar'].includes(item.skill) && item.options.length === 4)
  .map(({ skill, level, passage = '', prompt, options }) => ({ skill, level, passage, prompt, options }))))
