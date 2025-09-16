import axios from 'axios';
import * as cheerio from 'cheerio';
import fs from 'fs/promises';

const WIKI_RANDOM_URL = 'https://id.m.wikipedia.org/wiki/Istimewa:Halaman_sembarang';
const JUMLAH_ARTIKEL = 5000;
const UKURAN_NGRAM = 3;
const UKURAN_BATCH = 5; 
const FILE_MODEL = 'model.json';
const FILE_CORPUS = 'corpus.json';

function bersihkanTeks(teks) {
    return teks
        .toLowerCase()
        .replace(/[^a-z\s]/g, '')
        .split(/\s+/)
        .filter(kata => kata.length > 0);
}

async function latihModel() {
    console.log('Memulai proses training...');
    let model = {};
    let corpus = [];

    try {
        const dataModelLama = await fs.readFile(FILE_MODEL, 'utf-8');
        model = JSON.parse(dataModelLama);
        console.log('Model lama berhasil dimuat. Melanjutkan training...');

        const dataCorpusLama = await fs.readFile(FILE_CORPUS, 'utf-8');
        corpus = JSON.parse(dataCorpusLama);
        console.log('Corpus lama berhasil dimuat.');
    } catch (error) {
        console.log('Model atau corpus lama tidak ditemukan. Membuat baru...');
    }

    for (let i = 0; i < JUMLAH_ARTIKEL; i += UKURAN_BATCH) {
        const promises = [];
        const sisaArtikel = JUMLAH_ARTIKEL - i;
        const ukuranBatchSekarang = Math.min(UKURAN_BATCH, sisaArtikel);

        console.log(`Mengambil batch artikel ${i + 1} sampai ${i + ukuranBatchSekarang}...`);

        for (let j = 0; j < ukuranBatchSekarang; j++) {
            promises.push(axios.get(WIKI_RANDOM_URL));
        }

        const hasilBatch = await Promise.allSettled(promises);

        hasilBatch.forEach((hasil, index) => {
            const nomorArtikel = i + index + 1;
            if (hasil.status === 'fulfilled') {
                const response = hasil.value;
                const $ = cheerio.load(response.data);

                $('#content p').each((_, p) => {
                    const teksParagraf = $(p).text();
                    const tokens = bersihkanTeks(teksParagraf);

                    if (tokens.length < UKURAN_NGRAM) return;

                    corpus.push(tokens);

                    for (let k = 0; k <= tokens.length - UKURAN_NGRAM; k++) {
                        const ngram = tokens.slice(k, k + UKURAN_NGRAM);
                        const konteks = ngram.slice(0, UKURAN_NGRAM - 1);
                        const kataBerikutnya = ngram[UKURAN_NGRAM - 1];

                        let levelSekarang = model;
                        for (const kata of konteks) {
                            if (!levelSekarang[kata]) {
                                levelSekarang[kata] = {};
                            }
                            levelSekarang = levelSekarang[kata];
                        }

                        if (!levelSekarang[kataBerikutnya]) {
                            levelSekarang[kataBerikutnya] = 0;
                        }
                        levelSekarang[kataBerikutnya]++;
                    }
                });
            } else {
                console.error(`Gagal mengambil artikel ke-${nomorArtikel}:`, hasil.reason.message);
            }
        });
        console.log(`Batch artikel ${i + 1} sampai ${i + ukuranBatchSekarang} selesai diproses.`);
    }

    await fs.writeFile(FILE_MODEL, JSON.stringify(model, null, 2));
    await fs.writeFile(FILE_CORPUS, JSON.stringify(corpus, null, 2));
    console.log(`\nTraining selesai. Model disimpan di ${FILE_MODEL} dan corpus di ${FILE_CORPUS}`);
}

latihModel();