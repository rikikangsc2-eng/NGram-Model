import express from 'express';
import fs from 'fs/promises';
import axios from 'axios';
import * as cheerio from 'cheerio';

const FILE_MODEL = 'model.json';
const FILE_CORPUS = 'corpus.json';
const UKURAN_NGRAM = 3;
const PANJANG_MAKSIMAL_RESPONS = 50;
const JUMLAH_KALIMAT_RINGKASAN = 5;

const app = express();
const PORT = process.env.PORT || 3000;

let model;
let corpus;
let frekuensiKata;

function bersihkanTeks(teks) {
    return teks
        .toLowerCase()
        .replace(/[^a-z\s]/g, '')
        .split(/\s+/)
        .filter(kata => kata.length > 0);
}

function pilihKataBerikutnya(prediksi) {
    if (!prediksi || Object.keys(prediksi).length === 0) {
        return null;
    }
    return Object.keys(prediksi).reduce((a, b) => prediksi[a] > prediksi[b] ? a : b);
}

function cariKonteksTerbaik(queryTokens, corpusData) {
    let skorTerbaik = -1;
    let hasilTerbaik = null;
    if (queryTokens.length === 0) return null;

    for (const paragrafTokens of corpusData) {
        const skor = queryTokens.filter(token => paragrafTokens.includes(token)).length;
        if (skor > skorTerbaik) {
            skorTerbaik = skor;
            hasilTerbaik = paragrafTokens;
        }
    }
    return skorTerbaik > 0 ? hasilTerbaik : null;
}

function hitungFrekuensiKata(corpusData) {
    const frekuensi = {};
    for (const paragraf of corpusData) {
        for (const kata of paragraf) {
            frekuensi[kata] = (frekuensi[kata] || 0) + 1;
        }
    }
    return frekuensi;
}

function buatRingkasanTeks(teksInput, frekuensiData) {
    const kalimatAsli = teksInput.split(/(?<=[.?!])\s+/).filter(k => k.trim().length > 0);
    if (kalimatAsli.length === 0) {
        return "Teks tidak mengandung kalimat yang valid untuk diringkas.";
    }

    const kalimatBerbobot = kalimatAsli.map((kalimat, index) => {
        const tokens = bersihkanTeks(kalimat);
        let skor = 0;
        for (const token of tokens) {
            skor += frekuensiData[token] || 0;
        }
        const skorNormal = tokens.length > 0 ? skor / tokens.length : 0;
        return { teks: kalimat.trim(), skor: skorNormal, indexAsli: index };
    });

    kalimatBerbobot.sort((a, b) => b.skor - a.skor);
    const kalimatTerpilih = kalimatBerbobot.slice(0, JUMLAH_KALIMAT_RINGKASAN);
    kalimatTerpilih.sort((a, b) => a.indexAsli - b.indexAsli);

    return kalimatTerpilih.map(k => k.teks).join(' ');
}

app.get('/generate', (req, res) => {
    const { text } = req.query;
    if (!text) {
        return res.status(400).json({ error: 'Query parameter "text" dibutuhkan.' });
    }

    const queryTokens = bersihkanTeks(text);
    const konteksAwal = cariKonteksTerbaik(queryTokens, corpus);

    if (!konteksAwal) {
        return res.status(404).json({ generated_text: "Maaf, tidak dapat menemukan konteks yang relevan." });
    }

    let respons = [...konteksAwal];
    let konteks = respons.slice(-(UKURAN_NGRAM - 1));
    const sisaPanjang = PANJANG_MAKSIMAL_RESPONS - respons.length;

    for (let i = 0; i < sisaPanjang; i++) {
        let levelSekarang = model;
        for (const kata of konteks) {
            if (levelSekarang && levelSekarang[kata]) {
                levelSekarang = levelSekarang[kata];
            } else {
                levelSekarang = null;
                break;
            }
        }

        const kataBerikutnya = pilihKataBerikutnya(levelSekarang);
        if (!kataBerikutnya) break;

        respons.push(kataBerikutnya);
        konteks = respons.slice(-(UKURAN_NGRAM - 1));
    }

    res.json({ original_text: text, generated_text: respons.join(' ') });
});

app.get('/ringkas', (req, res) => {
    const { text } = req.query;
    if (!text) {
        return res.status(400).json({ error: 'Query parameter "text" dibutuhkan.' });
    }
    const ringkasan = buatRingkasanTeks(text, frekuensiKata);
    res.json({ original_text: text, summary: ringkasan });
});

app.get('/search', async (req, res) => {
    const { text } = req.query;
    if (!text) {
        return res.status(400).json({ error: 'Query parameter "text" dibutuhkan.' });
    }

    const searchUrl = `https://search.yahoo.com/search?p=${encodeURIComponent(text)}`;

    try {
        const response = await axios.get(searchUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36' }
        });

        const $ = cheerio.load(response.data);
        const scrapedText = $('body').text();

        if (!scrapedText || scrapedText.trim().length === 0) {
            return res.status(404).json({ query: text, error: "Tidak dapat mengekstrak teks dari hasil pencarian." });
        }

        const ringkasan = buatRingkasanTeks(scrapedText, frekuensiKata);
        res.json({ query: text, summary: ringkasan });

    } catch (error) {
        res.status(500).json({ error: 'Gagal melakukan pencarian atau memproses hasil.', details: error.message });
    }
});


async function startServer() {
    try {
        const dataModel = await fs.readFile(FILE_MODEL, 'utf-8');
        model = JSON.parse(dataModel);
        const dataCorpus = await fs.readFile(FILE_CORPUS, 'utf-8');
        corpus = JSON.parse(dataCorpus);
        frekuensiKata = hitungFrekuensiKata(corpus);

        app.listen(PORT, () => {
            console.log(`Server API berjalan di http://localhost:${PORT}`);
            console.log('Model dan Corpus berhasil dimuat. API siap digunakan.');
        });
    } catch (error) {
        console.error(`Error: Gagal memuat file '${FILE_MODEL}' atau '${FILE_CORPUS}'.`);
        console.error('Pastikan Anda sudah menjalankan "npm run train" terlebih dahulu.');
        process.exit(1);
    }
}

startServer();