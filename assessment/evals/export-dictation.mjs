// Prints the dictation clips and their texts for evals/speech.py. Run "npm run build:api" first.
import bankModule from '../dist-api/api/bank/index.js'

console.log(JSON.stringify(bankModule.bank.filter(item => item.format === 'dictation').map(item => ({ file: item.audio.split('/').at(-1), text: item.accepted[0] }))))
