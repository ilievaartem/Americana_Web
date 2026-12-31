# Джерела аудіювання

Файли `listen-*.wav` містять живі голоси читців LibriVox з корпусу
[LibriSpeech (OpenSLR SLR12)](https://www.openslr.org/12/), підкорпус
`dev-clean`. Укладачі корпусу: Vassil Panayotov, Guoguo Chen, Daniel Povey
та Sanjeev Khudanpur. Матеріал використано за ліцензією
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).
Вибрані уривки перетворено з FLAC у WAV і вирівняно за гучністю.
Швидкість, текст і голоси оригінальних читців збережено.

| Файл у тесті | Ідентифікатор LibriSpeech | Запис у дзеркалі корпусу |
|---|---|---|
| listen-o1.wav | 2277-149896-0017 | [Запис 17](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=17) |
| listen-o2.wav | 3000-15664-0039 | [Запис 2008](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=2008) |
| listen-o3.wav | 6295-244435-0039 | [Запис 819](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=819) |
| listen-f1.wav | 3081-166546-0038 | [Запис 1612](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=1612) |
| listen-f2.wav | 6241-61943-0010 | [Запис 2402](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=2402) |
| listen-f3.wav | 777-126732-0030 | [Запис 410](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=410) |
| listen-h1.wav | 777-126732-0029 | [Запис 409](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=409) |
| listen-h2.wav | 3000-15664-0033 | [Запис 2002](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=2002) |
| listen-h3.wav | 3081-166546-0029 | [Запис 1603](https://huggingface.co/datasets/openslr/librispeech_asr/viewer/clean/validation?row=1603) |

## Синтезовані доріжки

Файли `dict-*.mp3`, `talk-*.mp3` і `scene-*.mp3` створено для цього тесту. Тексти оригінальні.
Мовлення синтезує [Piper](https://github.com/rhasspy/piper) з голосами `en_US-ljspeech-high`,
`en_US-norman-medium`, `en_US-john-medium` і `en_US-kristin-medium`, навченими на записах суспільного надбання.
Повторне створення: `evals/make-audio.py`.
