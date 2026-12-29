// AAC and other sound files, through what comes with Windows.
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
extern "C" bool write_m4a(const wchar_t *f, float *const *ch, uint32_t frames) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED); if (FAILED(MFStartup(MF_VERSION))) return false;
    IMFSinkWriter *w = nullptr; IMFMediaType *o = nullptr, *i = nullptr; DWORD s = 0; bool good = false;
    auto type = [](IMFMediaType **t, const GUID &sub) { MFCreateMediaType(t); (*t)->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio); (*t)->SetGUID(MF_MT_SUBTYPE, sub); (*t)->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16); (*t)->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, 48000); (*t)->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, 2); };
    if (SUCCEEDED(MFCreateSinkWriterFromURL(f, nullptr, nullptr, &w))) {
        type(&o, MFAudioFormat_AAC); o->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 24000); type(&i, MFAudioFormat_PCM); i->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT, 4); i->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 192000);
        good = SUCCEEDED(w->AddStream(o, &s)) && SUCCEEDED(w->SetInputMediaType(s, i, nullptr)) && SUCCEEDED(w->BeginWriting());
        for (uint32_t at = 0; at < frames && good;) { uint32_t k = frames - at < 48000 ? frames - at : 48000; IMFMediaBuffer *b; IMFSample *m; BYTE *d; MFCreateMemoryBuffer(k * 4, &b); b->Lock(&d, nullptr, nullptr); auto *p = (int16_t *)d;
            for (uint32_t q = 0; q < k; q++) for (int c = 0; c < 2; c++) { float v = ch[c][at + q]; v = v > 1 ? 1 : v < -1 ? -1 : v; *p++ = (int16_t)std::lrintf(v * 32767); }
            b->Unlock(); b->SetCurrentLength(k * 4); MFCreateSample(&m); m->AddBuffer(b); m->SetSampleTime((LONGLONG)at * 10000000 / 48000); m->SetSampleDuration((LONGLONG)k * 10000000 / 48000); good = SUCCEEDED(w->WriteSample(s, m)); m->Release(); b->Release(); at += k; }
        good = good && SUCCEEDED(w->Finalize());
    }
    if (o) o->Release(); if (i) i->Release(); if (w) w->Release(); MFShutdown(); return good;
}
extern "C" float *read_sound(const wchar_t *f, unsigned *ch, unsigned *rate, uint64_t *frames) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED); *frames = 0; if (FAILED(MFStartup(MF_VERSION))) return nullptr;
    const DWORD first = (DWORD)MF_SOURCE_READER_FIRST_AUDIO_STREAM; IMFSourceReader *r = nullptr; IMFMediaType *t = nullptr, *is = nullptr; float *v = nullptr; size_t n = 0, room = 0; UINT32 c = 0, hz = 0; bool good = false;
    if (SUCCEEDED(MFCreateSourceReaderFromURL(f, nullptr, &r)) && SUCCEEDED(MFCreateMediaType(&t))) {
        t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio); t->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_Float); r->SetStreamSelection((DWORD)MF_SOURCE_READER_ALL_STREAMS, FALSE); r->SetStreamSelection(first, TRUE);
        good = SUCCEEDED(r->SetCurrentMediaType(first, nullptr, t)) && SUCCEEDED(r->GetCurrentMediaType(first, &is)) && SUCCEEDED(is->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &c)) && SUCCEEDED(is->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &hz)) && c && hz;
        while (good) { DWORD flags = 0; IMFSample *m = nullptr; if (FAILED(r->ReadSample(first, 0, nullptr, &flags, nullptr, &m))) { good = false; break; }
            if (m) { IMFMediaBuffer *b = nullptr; BYTE *d; DWORD k = 0; if (SUCCEEDED(m->ConvertToContiguousBuffer(&b)) && SUCCEEDED(b->Lock(&d, nullptr, &k))) { size_t q = k / 4; if (n + q > room) { room = (n + q) * 2; auto *w = (float *)realloc(v, room * 4); if (!w) good = false; else v = w; } if (good) { memcpy(v + n, d, q * 4); n += q; } b->Unlock(); } if (b) b->Release(); m->Release(); }
            if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break; }
    }
    if (is) is->Release(); if (t) t->Release(); if (r) r->Release(); MFShutdown(); if (!good || !n) { free(v); return nullptr; } *ch = c; *rate = hz; *frames = n / c; return v;
}
