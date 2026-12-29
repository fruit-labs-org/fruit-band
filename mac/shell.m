#import <mach/mach.h>
// The thin macOS layer under the Fruit Band app: window, painting, keys, menus, sound, microphone, MIDI and files.
// It holds no app logic. The app is written in Blood (mac/src) and runs on its own thread; it calls the sh_*
// functions below and receives events from sh_next. The sound engine is the same Blood engine the web page uses (../src).
#import <sys/stat.h>
#import <fcntl.h>
#import <AppKit/AppKit.h>
#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>
#import <CoreAudio/CoreAudio.h>
#import <CoreMIDI/CoreMIDI.h>
#import <CoreText/CoreText.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <os/lock.h>
#import <pthread.h>
#import <stdatomic.h>
#import <mach/mach_time.h>
#import <sys/mman.h>
#import <sys/socket.h>
#import <sys/un.h>
#include "engine.h"

extern uint32_t swara_mcp(void);              // the other side of the agents' door, run with --mcp
extern uint32_t swara_app(void);              // the Blood app; returns when the window closes
extern int32_t swa_thread_enter(void);
extern void swa_thread_leave(void);
extern const char *swa_last_trap_msg(void);

#define RATE 48000.0
#define WORDS (20000 * 4)
#define POOL (48000u * 60u * 60u)             // an hour of microphone sound, taken from memory only as it fills

typedef struct { uint32_t kind, a, b, c; float x, y, z, w; } Ev;
typedef struct { uint32_t op, color; float x, y, w, h, r, p; uint32_t t0, t1; } Cmd;
typedef struct { uint32_t id, role, on, t0, t1, v0, v1; float x, y, w, h; } Acc;
enum { EV_DOWN = 1, EV_MOVE, EV_UP, EV_WHEEL = 5, EV_KEY, EV_KEYUP, EV_SIZE, EV_MENU, EV_POPUP, EV_MIDI, EV_FIELD, EV_BLUR, EV_PRESS, EV_ADJUST, EV_OPEN, EV_DIALOG, EV_MODS, EV_ENGINE, EV_QUIT, EV_THEME, EV_PINCH, EV_FIELD_END, EV_DEVICES, EV_AGENT };

static bool testing(void) { static int t = -1; if (t < 0) t = getenv("SWARA_SCRIPT") != NULL; return t; }
static bool rough(void) { static int t = -1; if (t < 0) t = getenv("SWARA_ROUGH") != NULL; return t; }
static NSString *support(void);
static double host_seconds(uint64_t t) { static mach_timebase_info_data_t b; if (!b.denom) mach_timebase_info(&b); return (double)t * b.numer / b.denom * 1e-9; }

// ---- Events, from the main and MIDI threads to the app thread ---------------------------------

#define QUEUE 1024
static Ev g_q[QUEUE]; static char *g_qt[QUEUE]; static uint32_t g_head, g_tail;
static pthread_mutex_t g_mu = PTHREAD_MUTEX_INITIALIZER; static pthread_cond_t g_cv = PTHREAD_COND_INITIALIZER;
static char *g_text;

static void push(Ev e, NSString *text) {
    pthread_mutex_lock(&g_mu);
    // Only the last of several pointer moves matters.
    if (e.kind == EV_MOVE && g_head != g_tail && g_q[(g_head - 1) % QUEUE].kind == EV_MOVE) g_q[(g_head - 1) % QUEUE] = e;
    else if (g_head - g_tail < QUEUE) { g_q[g_head % QUEUE] = e; g_qt[g_head % QUEUE] = text ? strdup(text.UTF8String) : NULL; g_head++; }
    pthread_cond_signal(&g_cv);
    pthread_mutex_unlock(&g_mu);
}

static uint32_t next_event(Ev *out, uint32_t ms);
static uint32_t last, lasta; static double g_gaps, g_rounds; static double g_since, g_slow, g_frames;
uint32_t sh_next(Ev *out, uint32_t ms) {
    double t = CACurrentMediaTime() - g_since; static double was; if (ms && was > 0) { double gap = CACurrentMediaTime() - was; if (gap > 0.030) g_gaps++; g_rounds++; } if (ms) was = CACurrentMediaTime(); if (g_since > 0 && t > 0.0005) { g_frames++; if (t > g_slow) g_slow = t; if (t > 0.12 && testing()) fprintf(stderr, "slow %.0f ms after event %u %u\n", t * 1000, last, lasta); }
    uint32_t k = next_event(out, ms); if (k) { last = out->kind; lasta = out->a; } g_since = CACurrentMediaTime(); return k;
}
static uint32_t next_event(Ev *out, uint32_t ms) {
    pthread_mutex_lock(&g_mu);
    if (g_head == g_tail && ms) {
        struct timespec t = { ms / 1000, (long)(ms % 1000) * 1000000 };
        pthread_cond_timedwait_relative_np(&g_cv, &g_mu, &t);
    }
    uint32_t got = g_head != g_tail;
    if (got) { *out = g_q[g_tail % QUEUE]; free(g_text); g_text = g_qt[g_tail % QUEUE]; g_qt[g_tail % QUEUE] = NULL; g_tail++; }
    pthread_mutex_unlock(&g_mu);
    return got;
}
/// The text that came with the last event.
uint32_t sh_text(uint8_t *out, size_t n) { size_t k = g_text ? strlen(g_text) : 0; if (k > n) k = n; if (k) memcpy(out, g_text, k); return (uint32_t)k; }
double sh_now(void) { return host_seconds(mach_absolute_time()); }

static NSString *place(const uint8_t *p, size_t n);
static NSString *str(const uint8_t *p, size_t n) { return [[NSString alloc] initWithBytes:p length:n encoding:NSUTF8StringEncoding] ?: @""; }

// ---- The engine and the sound card ------------------------------------------------------------

typedef struct { uint32_t op, a, b, c, d; float x, y, z; uint32_t *data; size_t n; } Msg;
#define RING 4096
static Msg g_ring[RING]; static _Atomic uint32_t g_rh, g_rt;
static uint32_t *g_dead[64]; static _Atomic uint32_t g_dh, g_dt;   // buffers the audio thread is done with
static swara_Engine *g_e; static float *g_pool; static const int16_t *g_pcm; static size_t g_pcm_n; static NSData *g_zones; static _Atomic uint32_t g_filled;
static AudioUnit g_out; static _Atomic bool g_broken;
static float g_fl[32], g_fr[32]; static uint32_t g_left;            // sound left over from the last block of 32
static struct { os_unfair_lock lock; float status[8], levels[22], loud[4]; uint32_t notes[WORDS], count; float version; double anchor_host, anchor_pos; } g_shared = { .lock = OS_UNFAIR_LOCK_INIT };
static bool g_anchored;

static bool ok(void) { if (!swe_last_trap_code()) return true; if (!atomic_exchange(&g_broken, true)) push((Ev){ .kind = EV_ENGINE }, nil); return false; }

static void take_messages(void) {
    uint32_t t = atomic_load_explicit(&g_rt, memory_order_relaxed), h = atomic_load_explicit(&g_rh, memory_order_acquire);
    for (; t != h; t++) {
        Msg m = g_ring[t % RING];
        if (!atomic_load(&g_broken)) {
            if (m.op == 100) sw_write_notes(g_e, m.data, m.n);
            else if (m.op == 101) sw_pieces(g_e, m.data, m.n); else if (m.op == 102) sw_curves(g_e, m.data, m.n);
            else { if (m.op == 6) g_anchored = false; sw_do(g_e, m.op, m.a, m.b, m.c, m.d, m.x, m.y, m.z); }
            ok();
        }
        if (m.data) { uint32_t d = atomic_load(&g_dh); g_dead[d % 64] = m.data; atomic_store(&g_dh, d + 1); }
    }
    atomic_store_explicit(&g_rt, t, memory_order_release);
}

// Tests make no sound, stay behind other windows, and answer dialogs by themselves when SWARA_ROUGH is set.
static _Atomic double g_busy, g_time, g_worst; static uint32_t g_late;
static OSStatus make_sound(const AudioTimeStamp *ts, UInt32 n, AudioBufferList *io);
static OSStatus render(void *ref, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *ts, UInt32 bus, UInt32 n, AudioBufferList *io) {
    if (!testing()) return make_sound(ts, n, io);
    double t = CACurrentMediaTime(); OSStatus e = make_sound(ts, n, io); t = CACurrentMediaTime() - t; double one = n / RATE;
    g_busy += t; g_time += one; if (t / one > g_worst) g_worst = t / one; if (t > one) g_late++;
    for (int c = 0; c < 2; c++) memset(io->mBuffers[c].mData, 0, n * 4);
    return e;
}
static OSStatus make_sound(const AudioTimeStamp *ts, UInt32 n, AudioBufferList *io) {
    float *l = io->mBuffers[0].mData, *r = io->mBuffers[1].mData;
    static _Thread_local bool entered; if (!entered) { swe_thread_enter(); entered = true; }
    take_messages();
    if (atomic_load(&g_broken)) { memset(l, 0, n * 4); memset(r, 0, n * 4); return noErr; }
    uint32_t at = 0;
    while (at < n && g_left) { l[at] = g_fl[32 - g_left]; r[at] = g_fr[32 - g_left]; at++; g_left--; }
    uint32_t whole = (n - at) / 32 * 32;
    if (whole) { sw_render_bank(g_e, l + at, whole, r + at, whole, g_pool, atomic_load(&g_filled), g_pcm, g_pcm_n); if (!ok()) return noErr; at += whole; }
    if (at < n) { sw_render_bank(g_e, g_fl, 32, g_fr, 32, g_pool, atomic_load(&g_filled), g_pcm, g_pcm_n); if (!ok()) return noErr; g_left = 32; while (at < n) { l[at] = g_fl[32 - g_left]; r[at] = g_fr[32 - g_left]; at++; g_left--; } }
    // Never wait here: if the app is reading, the numbers go out next time.
    if (os_unfair_lock_trylock(&g_shared.lock)) {
        float st[8], lv[22]; sw_status(g_e, st, 8); sw_levels(g_e, lv, 22);
        memcpy(g_shared.status, st, sizeof st); sw_loudness(g_e, g_shared.loud, 4);
        for (int i = 0; i < 22; i++) g_shared.levels[i] = fmaxf(g_shared.levels[i], lv[i]);
        if (st[3] != g_shared.version) { g_shared.version = st[3]; g_shared.count = sw_read_notes(g_e, g_shared.notes, WORDS); }
        if (st[1] == 1 && !g_anchored && st[0] >= 0) { g_anchored = true; g_shared.anchor_pos = st[0]; g_shared.anchor_host = host_seconds(ts->mHostTime) + (n + g_left) / RATE; }
        os_unfair_lock_unlock(&g_shared.lock);
    }
    return noErr;
}

static AudioDeviceID out_device(void) {
    AudioDeviceID d = 0; UInt32 s = sizeof d;
    AudioObjectPropertyAddress a = { kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, 0, NULL, &s, &d); return d;
}
static UInt32 device_number(AudioDeviceID d, AudioObjectPropertySelector what) {
    UInt32 v = 0, s = sizeof v; AudioObjectPropertyAddress a = { what, kAudioObjectPropertyScopeOutput, kAudioObjectPropertyElementMain };
    AudioObjectGetPropertyData(d, &a, 0, NULL, &s, &v); return v;
}
static void small_buffer(void) {
    AudioDeviceID d = out_device(); UInt32 n = 128;
    AudioObjectPropertyAddress a = { kAudioDevicePropertyBufferFrameSize, kAudioObjectPropertyScopeOutput, kAudioObjectPropertyElementMain };
    AudioObjectSetPropertyData(d, &a, 0, NULL, sizeof n, &n);
}
/// Seconds between the engine making a sound and the player hearing it.
float sh_latency(void) {
    AudioDeviceID d = out_device(); Float64 rate = RATE; UInt32 s = sizeof rate;
    AudioObjectPropertyAddress a = { kAudioDevicePropertyNominalSampleRate, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    AudioObjectGetPropertyData(d, &a, 0, NULL, &s, &rate); if (rate < 8000) rate = RATE;
    return (float)((device_number(d, kAudioDevicePropertyLatency) + device_number(d, kAudioDevicePropertySafetyOffset) + device_number(d, kAudioDevicePropertyBufferFrameSize)) / rate);
}
/// The recorded instruments: one big file, mapped, so only what is played takes memory.
static void load_bank(void) {
    static const int16_t none[2]; g_pcm = none; g_pcm_n = 2;
    NSString *dir = NSBundle.mainBundle.resourcePath; int fd = open([dir stringByAppendingPathComponent:@"bank.i16"].fileSystemRepresentation, O_RDONLY); struct stat st;
    if (fd < 0 || fstat(fd, &st) || !st.st_size) { NSLog(@"Fruit Band: no recordings, every sound is calculated"); return; }
    void *m = mmap(NULL, st.st_size, PROT_READ, MAP_PRIVATE, fd, 0); close(fd); if (m == MAP_FAILED) return;
    g_pcm = m; g_pcm_n = st.st_size / 2; g_zones = [NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:@"zones.bin"]];
    // The start of every recording stays in memory, and the rest is read ahead, so the sound never waits for the disk.
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        const swara_Zone *z = g_zones.bytes; size_t n = g_zones.length / sizeof *z, page = 16384;
        for (size_t i = 0; i < n; i++) { uintptr_t a = (uintptr_t)(g_pcm + z[i].first) / page * page; mlock((void *)a, MIN((size_t)z[i].frames, 12000) * 4 + page); }
        volatile int16_t sum = 0; for (size_t i = 0; i < g_pcm_n; i += page / 2) sum += g_pcm[i];
    });
}
static void with_zones(swara_Engine *e) { if (g_zones) sw_zones(e, g_zones.bytes, g_zones.length / sizeof(swara_Zone)); }
/// 1 when an instrument is a real recording.
uint32_t sh_real(uint32_t inst) { return sw_real(g_e, inst); }
static void start_engine(void) { memset(g_e, 0, sw_size()); sw_init(g_e); with_zones(g_e); g_left = 0; atomic_store(&g_broken, false); }
static void start_sound(void) {
    g_e = aligned_alloc(64, (sw_size() + 63) / 64 * 64);
    g_pool = mmap(NULL, (size_t)POOL * 4, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);
    load_bank(); start_engine(); small_buffer();
    AudioComponentDescription cd = { kAudioUnitType_Output, kAudioUnitSubType_DefaultOutput, kAudioUnitManufacturer_Apple, 0, 0 };
    AudioComponentInstanceNew(AudioComponentFindNext(NULL, &cd), &g_out);
    AudioStreamBasicDescription f = { RATE, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked | kAudioFormatFlagIsNonInterleaved, 4, 1, 4, 2, 32, 0 };
    AudioUnitSetProperty(g_out, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &f, sizeof f);
    AURenderCallbackStruct cb = { render, NULL };
    AudioUnitSetProperty(g_out, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &cb, sizeof cb);
    OSStatus e = AudioUnitInitialize(g_out); if (!e) e = AudioOutputUnitStart(g_out);
    if (e) NSLog(@"Fruit Band: no sound output (%d)", (int)e);
    AudioObjectPropertyAddress a = { kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain };
    AudioObjectAddPropertyListenerBlock(kAudioObjectSystemObject, &a, dispatch_get_main_queue(), ^(UInt32 k, const AudioObjectPropertyAddress *p) { small_buffer(); push((Ev){ .kind = EV_DEVICES }, nil); });
}
static void post(Msg m) {
    uint32_t h = atomic_load_explicit(&g_rh, memory_order_relaxed);
    for (int i = 0; h - atomic_load_explicit(&g_rt, memory_order_acquire) >= RING; i++) { if (i > 200) { free(m.data); return; } usleep(1000); }
    g_ring[h % RING] = m; atomic_store_explicit(&g_rh, h + 1, memory_order_release);
}
void sh_send(uint32_t op, uint32_t a, uint32_t b, uint32_t c, uint32_t d, float x, float y, float z) { post((Msg){ op, a, b, c, d, x, y, z, NULL, 0 }); }
static void send_words(uint32_t op, const uint32_t *w, size_t n) {
    uint32_t t = atomic_load(&g_dt); while (t != atomic_load(&g_dh)) free(g_dead[t++ % 64]); atomic_store(&g_dt, t);
    uint32_t *copy = malloc(n * 4 + 16); memcpy(copy, w, n * 4); post((Msg){ .op = op, .data = copy, .n = n });
}
void sh_notes(const uint32_t *w, size_t n) { send_words(100, w, n); }
void sh_clips(const uint32_t *w, size_t n) { send_words(101, w, n); }
void sh_curves(const uint32_t *w, size_t n) { send_words(102, w, n); }
uint32_t sh_read_notes(uint32_t *out, size_t n) {
    os_unfair_lock_lock(&g_shared.lock); uint32_t k = g_shared.count; if (k * 4 > n) k = (uint32_t)(n / 4); memcpy(out, g_shared.notes, k * 16); os_unfair_lock_unlock(&g_shared.lock); return k;
}
/// Eight status numbers, 22 levels, 4 of loudness.
void sh_status(float *out, size_t n) {
    if (n < 34) return;
    os_unfair_lock_lock(&g_shared.lock); memcpy(out, g_shared.status, 32); memcpy(out + 8, g_shared.levels, 88); memset(g_shared.levels, 0, 88); memcpy(out + 30, g_shared.loud, 16); os_unfair_lock_unlock(&g_shared.lock);
}
void sh_engine_reset(void) { AudioOutputUnitStop(g_out); start_engine(); AudioOutputUnitStart(g_out); }

// ---- Microphone -------------------------------------------------------------------------------

static AVAudioEngine *g_mic; static double g_mic_host; static uint32_t g_mic_first; static _Atomic uint32_t g_mic_level; static _Atomic bool g_mic_on;

/// 0 not asked yet, 1 refused, 2 allowed.
uint32_t sh_mic_allowed(void) {
    if (rough()) return 2;
    AVAuthorizationStatus s = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
    return s == AVAuthorizationStatusAuthorized ? 2 : s == AVAuthorizationStatusNotDetermined ? 0 : 1;
}
void sh_mic_ask(void) { [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL yes) { push((Ev){ .kind = EV_DIALOG, .a = 900, .b = yes }, nil); }]; }

/// Starts recording into the pool. Returns 1 when sound is on its way.
uint32_t sh_mic_start(void) {
    if (rough()) { g_mic_first = atomic_load(&g_filled); g_mic_host = host_seconds(mach_absolute_time()); atomic_store(&g_mic_on, true);
        [NSThread detachNewThreadWithBlock:^{ double k = 0; while (atomic_load(&g_mic_on)) { usleep(10000); uint32_t at = atomic_load(&g_filled), n = MIN(480u, POOL - at); for (uint32_t i = 0; i < n; i++) g_pool[at + i] = 0.2f * sinf((float)fmod(k++ * 0.0288, 2 * M_PI)); atomic_store(&g_filled, at + n); } }]; return 1; }
    __block uint32_t good = 0;
    dispatch_sync(dispatch_get_main_queue(), ^{ @try {
        g_mic = [AVAudioEngine new]; AVAudioInputNode *in = g_mic.inputNode; AVAudioFormat *from = [in outputFormatForBus:0];
        if (from.sampleRate < 1 || !from.channelCount) { g_mic = nil; return; }
        AVAudioFormat *to = [[AVAudioFormat alloc] initWithCommonFormat:AVAudioPCMFormatFloat32 sampleRate:RATE channels:1 interleaved:NO];
        AVAudioFormat *mono = [[AVAudioFormat alloc] initWithCommonFormat:AVAudioPCMFormatFloat32 sampleRate:from.sampleRate channels:1 interleaved:NO];
        AVAudioConverter *conv = [[AVAudioConverter alloc] initFromFormat:mono toFormat:to];
        g_mic_first = atomic_load(&g_filled); g_mic_host = 0; atomic_store(&g_mic_on, true);
        double late = in.presentationLatency;
        [in installTapOnBus:0 bufferSize:1024 format:from block:^(AVAudioPCMBuffer *b, AVAudioTime *when) {
            if (!atomic_load(&g_mic_on) || !b.frameLength) return;
            if (g_mic_host == 0) g_mic_host = host_seconds(when.hostTime) - late;
            AVAudioPCMBuffer *m = [[AVAudioPCMBuffer alloc] initWithPCMFormat:mono frameCapacity:b.frameLength]; m.frameLength = b.frameLength;
            float *d = m.floatChannelData[0]; uint32_t ch = from.channelCount > 2 ? 1 : from.channelCount;
            for (uint32_t i = 0; i < b.frameLength; i++) { float v = 0; for (uint32_t c = 0; c < ch; c++) v += b.floatChannelData[c][i * b.stride]; d[i] = v / ch; }
            AVAudioPCMBuffer *o = [[AVAudioPCMBuffer alloc] initWithPCMFormat:to frameCapacity:(uint32_t)(b.frameLength * RATE / from.sampleRate) + 64];
            __block bool given = false; NSError *err;
            [conv convertToBuffer:o error:&err withInputFromBlock:^AVAudioBuffer *(AVAudioPacketCount k, AVAudioConverterInputStatus *st) { if (given) { *st = AVAudioConverterInputStatus_NoDataNow; return nil; } given = true; *st = AVAudioConverterInputStatus_HaveData; return m; }];
            uint32_t at = atomic_load(&g_filled), n = o.frameLength; if (at + n > POOL) n = POOL - at;
            float top = 0; for (uint32_t i = 0; i < n; i++) { float v = o.floatChannelData[0][i]; g_pool[at + i] = v; top = fmaxf(top, fabsf(v)); }
            atomic_store(&g_filled, at + n); atomic_store(&g_mic_level, (uint32_t)(top * 1000));
        }];
        NSError *e; [g_mic prepare]; good = [g_mic startAndReturnError:&e]; if (!good) { NSLog(@"Fruit Band: microphone: %@", e); atomic_store(&g_mic_on, false); g_mic = nil; }
    } @catch (NSException *x) { NSLog(@"Fruit Band: microphone: %@", x); atomic_store(&g_mic_on, false); g_mic = nil; } });
    return good;
}
void sh_mic_stop(void) { if (rough()) { atomic_store(&g_mic_on, false); return; } atomic_store(&g_mic_on, false); dispatch_sync(dispatch_get_main_queue(), ^{ [g_mic.inputNode removeTapOnBus:0]; [g_mic stop]; g_mic = nil; }); }
/// First sample, samples so far, where in the song (ticks) and how many seconds after that point the first sample was heard, loudness.
void sh_mic_state(double *out, size_t n) {
    if (n < 5) return;
    os_unfair_lock_lock(&g_shared.lock); double pos = g_shared.anchor_pos, host = g_shared.anchor_host; os_unfair_lock_unlock(&g_shared.lock);
    out[0] = g_mic_first; out[1] = atomic_load(&g_filled) - g_mic_first; out[2] = pos; out[3] = g_mic_host > 0 ? g_mic_host - host : 0; out[4] = atomic_load(&g_mic_level) / 1000.0;
}

uint32_t sh_pool_used(void) { return atomic_load(&g_filled); }
void sh_pool_clear(void) { atomic_store(&g_filled, 0); }

/// Reads any sound file into the pool as mono. Returns its length in samples.
uint32_t sh_import(const uint8_t *p, size_t n) { @autoreleasepool {
    NSError *e; AVAudioFile *f = [[AVAudioFile alloc] initForReading:[NSURL fileURLWithPath:place(p, n)] error:&e]; if (!f || !f.length) return 0;
    AVAudioFormat *to = [[AVAudioFormat alloc] initWithCommonFormat:AVAudioPCMFormatFloat32 sampleRate:RATE channels:f.processingFormat.channelCount interleaved:NO];
    AVAudioConverter *conv = [[AVAudioConverter alloc] initFromFormat:f.processingFormat toFormat:to];
    AVAudioPCMBuffer *in = [[AVAudioPCMBuffer alloc] initWithPCMFormat:f.processingFormat frameCapacity:16384], *o = [[AVAudioPCMBuffer alloc] initWithPCMFormat:to frameCapacity:65536];
    uint32_t first = atomic_load(&g_filled), at = first, ch = to.channelCount;
    for (;;) {
        AVAudioConverterOutputStatus s = [conv convertToBuffer:o error:&e withInputFromBlock:^AVAudioBuffer *(AVAudioPacketCount k, AVAudioConverterInputStatus *st) {
            if (![f readIntoBuffer:in error:nil] || !in.frameLength) { *st = AVAudioConverterInputStatus_EndOfStream; return nil; } *st = AVAudioConverterInputStatus_HaveData; return in; }];
        for (uint32_t i = 0; i < o.frameLength && at < POOL; i++, at++) { float v = 0; for (uint32_t c = 0; c < ch; c++) v += o.floatChannelData[c][i]; g_pool[at] = v / ch; }
        if (s != AVAudioConverterOutputStatus_HaveData || at >= POOL) break;
    }
    atomic_store(&g_filled, at); return at - first;
} }

static bool write_sound(NSString *path, float *const *ch, int channels, uint32_t frames, bool aac, bool full) {
    NSDictionary *s = aac ? @{ AVFormatIDKey: @(kAudioFormatMPEG4AAC), AVSampleRateKey: @(RATE), AVNumberOfChannelsKey: @(channels), AVEncoderBitRateKey: @256000 }
        : @{ AVFormatIDKey: @(kAudioFormatLinearPCM), AVSampleRateKey: @(RATE), AVNumberOfChannelsKey: @(channels), AVLinearPCMBitDepthKey: @(full ? 32 : 24), AVLinearPCMIsFloatKey: @(full), AVLinearPCMIsBigEndianKey: @NO };
    NSError *e; NSURL *u = [NSURL fileURLWithPath:path]; [NSFileManager.defaultManager removeItemAtURL:u error:nil];
    AVAudioFile *f = [[AVAudioFile alloc] initForWriting:u settings:s commonFormat:AVAudioPCMFormatFloat32 interleaved:NO error:&e]; if (!f) { NSLog(@"Fruit Band: %@", e); return false; }
    AVAudioPCMBuffer *b = [[AVAudioPCMBuffer alloc] initWithPCMFormat:f.processingFormat frameCapacity:65536];
    for (uint32_t at = 0; at < frames;) { uint32_t k = MIN(65536u, frames - at); for (int c = 0; c < channels; c++) memcpy(b.floatChannelData[c], ch[c] + at, k * 4); b.frameLength = k; if (![f writeFromBuffer:b error:&e]) { NSLog(@"Fruit Band: %@", e); return false; } at += k; }
    return true;
}
/// Saves the used part of the pool next to a song.
uint32_t sh_pool_save(const uint8_t *p, size_t n) { @autoreleasepool { return write_sound(place(p, n), (float *[]){ g_pool }, 1, atomic_load(&g_filled), false, true); } }

/// The same without waiting: what is in the pool never changes, so it can be written while the music goes on.
static dispatch_queue_t keeper(void) { static dispatch_queue_t q; static dispatch_once_t o; dispatch_once(&o, ^{ q = dispatch_queue_create("keep", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_UTILITY, 0)); }); return q; }
void sh_pool_keep(const uint8_t *p, size_t n) {
    static _Atomic uint32_t newest; uint32_t me = atomic_fetch_add(&newest, 1) + 1, frames = atomic_load(&g_filled); NSString *f = place(p, n), *t = [f stringByAppendingString:@".new.wav"]; [NSFileManager.defaultManager createDirectoryAtPath:f.stringByDeletingLastPathComponent withIntermediateDirectories:YES attributes:nil error:nil];
    dispatch_async(keeper(), ^{ @autoreleasepool { if (me == atomic_load(&newest) && write_sound(t, (float *[]){ g_pool }, 1, frames, false, true)) rename(t.fileSystemRepresentation, f.fileSystemRepresentation); } });
}

// ---- Saving the song as sound -----------------------------------------------------------------

static swara_Engine *g_b; static float *g_bl, *g_br; static uint32_t g_bn, g_bcap;
void sh_bounce_open(uint32_t frames) { g_b = aligned_alloc(64, (sw_size() + 63) / 64 * 64); memset(g_b, 0, sw_size()); sw_init(g_b); with_zones(g_b); g_bcap = (frames + 31) / 32 * 32; g_bl = calloc(g_bcap, 4); g_br = calloc(g_bcap, 4); g_bn = 0; }
void sh_bounce_do(uint32_t op, uint32_t a, uint32_t b, uint32_t c, uint32_t d, float x, float y, float z) { sw_do(g_b, op, a, b, c, d, x, y, z); }
void sh_bounce_words(uint32_t clips, const uint32_t *w, size_t n) { if (clips == 2) sw_curves(g_b, w, n); else if (clips) sw_pieces(g_b, w, n); else sw_write_notes(g_b, w, n); }
/// Makes the next piece; returns how much is done, 0 to 1.
float sh_bounce_run(uint32_t frames) { uint32_t k = MIN(frames / 32 * 32, g_bcap - g_bn); if (k) sw_render_bank(g_b, g_bl + g_bn, k, g_br + g_bn, k, g_pool, atomic_load(&g_filled), g_pcm, g_pcm_n); g_bn += k; return g_bcap ? (float)g_bn / g_bcap : 1; }
/// Trims the silence at the end after `least` frames, writes the file and lets go of the memory. An empty path only lets go.
uint32_t sh_bounce_save(const uint8_t *p, size_t n, uint32_t least, uint32_t fade) { @autoreleasepool {
    uint32_t end = g_bn, good = 0; while (end > least && fabsf(g_bl[end - 1]) + fabsf(g_br[end - 1]) < 0.0003f) end--;
    for (uint32_t i = 0; i < 4800 && i < end; i++) { float g = i / 4800.0f; if (end < g_bn || end > least) { g_bl[end - 1 - i] *= g; g_br[end - 1 - i] *= g; } }
    for (uint32_t i = 0; i < fade && i < end; i++) { float g = (float)i / fade; g_bl[end - 1 - i] *= g; g_br[end - 1 - i] *= g; }
    if (n) { NSString *path = str(p, n); good = write_sound(path, (float *[]){ g_bl, g_br }, 2, end, [path.pathExtension.lowercaseString isEqual:@"m4a"], false); }
    free(g_b); free(g_bl); free(g_br); g_b = NULL; g_bl = g_br = NULL; return good;
} }

// ---- MIDI keyboards ---------------------------------------------------------------------------

static MIDIClientRef g_midi; static MIDIPortRef g_port; static _Atomic uint32_t g_midi_count;
static void midi_connect(void) { ItemCount n = MIDIGetNumberOfSources(); for (ItemCount i = 0; i < n; i++) MIDIPortConnectSource(g_port, MIDIGetSource(i), NULL); atomic_store(&g_midi_count, (uint32_t)n); push((Ev){ .kind = EV_DEVICES }, nil); }
static void start_midi(void) {
    if (MIDIClientCreateWithBlock(CFSTR("Fruit Band"), &g_midi, ^(const MIDINotification *m) { if (m->messageID == kMIDIMsgSetupChanged) dispatch_async(dispatch_get_main_queue(), ^{ midi_connect(); }); })) return;
    MIDIInputPortCreateWithProtocol(g_midi, CFSTR("Fruit Band in"), kMIDIProtocol_1_0, &g_port, ^(const MIDIEventList *list, void *src) {
        const MIDIEventPacket *p = list->packet;
        for (UInt32 i = 0; i < list->numPackets; i++, p = MIDIEventPacketNext(p)) for (UInt32 w = 0; w < p->wordCount; w++) {
            UInt32 v = p->words[w]; if (v >> 28 == 2) push((Ev){ .kind = EV_MIDI, .a = (v >> 20) & 15, .b = (v >> 8) & 127, .c = v & 127 }, nil);
        }
    });
    midi_connect();
}
uint32_t sh_midi_count(void) { return atomic_load(&g_midi_count); }

// ---- Painting: each panel is a layer, drawn off the main thread and only when it changed ------

@interface Panel : NSObject { @public CALayer *layer; Cmd *cmds; size_t n; uint8_t *text; size_t tn; CGRect frame; float scale; uint32_t seen; bool queued; } @end
@implementation Panel - (void)dealloc { free(cmds); free(text); } @end

static NSWindow *g_win; static NSView *g_view; static NSMutableDictionary<NSNumber *, Panel *> *g_panels; static uint32_t g_frame; static dispatch_queue_t g_paint;
static float g_scale = 2; static NSMutableArray<NSImage *> *g_art;

static CTFontRef font(float size, int weight) {
    static NSMutableDictionary *fonts; if (!fonts) fonts = [NSMutableDictionary new];
    @synchronized (fonts) {
        NSNumber *k = @((int)(size * 10) * 100 + weight); id f = fonts[k];
        if (!f) {
            static NSFontWeight w[4]; w[0] = NSFontWeightRegular; w[1] = NSFontWeightMedium; w[2] = NSFontWeightSemibold; w[3] = NSFontWeightBold;
            NSFont *x = [NSFont systemFontOfSize:size weight:w[weight & 3]];
            if (weight & 4) { x = [NSFont monospacedDigitSystemFontOfSize:size weight:w[weight & 3]]; NSFontDescriptor *d = [x.fontDescriptor fontDescriptorWithDesign:NSFontDescriptorSystemDesignRounded]; if (d) x = [NSFont fontWithDescriptor:d size:size]; }
            fonts[k] = f = x;
        }
        return (__bridge CTFontRef)f;
    }
}
static CTLineRef line_of(NSString *s, float size, int weight, CGColorRef c) {
    NSDictionary *a = @{ (id)kCTFontAttributeName: (__bridge id)font(size, weight), (id)kCTForegroundColorAttributeName: (__bridge id)c };
    return CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)[[NSAttributedString alloc] initWithString:s attributes:a]);
}
float sh_text_width(const uint8_t *p, size_t n, float size, uint32_t weight) { @autoreleasepool { CTLineRef l = line_of(str(p, n), size, weight, CGColorGetConstantColor(kCGColorBlack)); float w = CTLineGetTypographicBounds(l, NULL, NULL, NULL); CFRelease(l); return w; } }

static NSImage *symbol(NSString *name, float size, NSColor *c) {
    static NSCache *cache; if (!cache) cache = [NSCache new];
    NSString *k = [NSString stringWithFormat:@"%@ %.1f %@", name, size, c]; NSImage *m = [cache objectForKey:k];
    if (!m) {
        NSImage *s = [NSImage imageWithSystemSymbolName:name accessibilityDescription:nil]; if (!s) { NSLog(@"Fruit Band: no symbol %@", name); return nil; }
        m = [s imageWithSymbolConfiguration:[[NSImageSymbolConfiguration configurationWithPointSize:size weight:NSFontWeightMedium] configurationByApplyingConfiguration:[NSImageSymbolConfiguration configurationWithPaletteColors:@[c]]]];
        if (m) [cache setObject:m forKey:k];
    }
    return m;
}
static CGColorRef rgba(CGColorSpaceRef cs, uint32_t c) { return CGColorCreate(cs, (CGFloat[]){ (c >> 24) / 255.0, ((c >> 16) & 255) / 255.0, ((c >> 8) & 255) / 255.0, (c & 255) / 255.0 }); }
static void round_path(CGContextRef g, CGRect r, float rad) { rad = MIN(rad, MIN(r.size.width, r.size.height) / 2); CGContextBeginPath(g); if (rad <= 0) CGContextAddRect(g, r); else { CGPathRef p = CGPathCreateWithRoundedRect(r, rad, rad, NULL); CGContextAddPath(g, p); CGPathRelease(p); } }

static CGImageRef paint(const Cmd *cmds, size_t n, const uint8_t *text, CGSize size, float scale) {
    static CGColorSpaceRef cs; static dispatch_once_t once; dispatch_once(&once, ^{ cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB); });
    size_t W = MAX(1, ceil(size.width * scale)), H = MAX(1, ceil(size.height * scale));
    CGContextRef g = CGBitmapContextCreate(NULL, W, H, 8, 0, cs, kCGImageAlphaPremultipliedFirst | kCGBitmapByteOrder32Host); if (!g) return NULL;
    CGContextTranslateCTM(g, 0, H); CGContextScaleCTM(g, scale, -scale); CGContextSetShouldSmoothFonts(g, false);
    NSGraphicsContext *ns = [NSGraphicsContext graphicsContextWithCGContext:g flipped:YES]; [NSGraphicsContext saveGraphicsState]; NSGraphicsContext.currentContext = ns;
    for (size_t i = 0; i < n; i++) {
        const Cmd *c = &cmds[i]; CGRect r = CGRectMake(c->x, c->y, c->w, c->h); CGColorRef col = rgba(cs, c->color);
        switch (c->op) {
        case 1: CGContextSetFillColorWithColor(g, col); if (c->r <= 0) CGContextFillRect(g, r); else { round_path(g, r, c->r); CGContextFillPath(g); } break;
        case 2: CGContextSetStrokeColorWithColor(g, col); CGContextSetLineWidth(g, c->p); round_path(g, CGRectInset(r, c->p / 2, c->p / 2), c->r - c->p / 2); CGContextStrokePath(g); break;
        case 3: { CGColorRef to = rgba(cs, c->t0); CGGradientRef gr = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)@[(__bridge id)col, (__bridge id)to], NULL);
            CGContextSaveGState(g); round_path(g, r, c->r); CGContextClip(g); CGContextDrawLinearGradient(g, gr, r.origin, c->p > 0 ? CGPointMake(CGRectGetMaxX(r), r.origin.y) : CGPointMake(r.origin.x, CGRectGetMaxY(r)), 0); CGContextRestoreGState(g); CGGradientRelease(gr); CGColorRelease(to); break; }
        case 4: { // text: r = weight + 8 * align, t0..t1 = bytes
            NSString *s = str(text + c->t0, c->t1 - c->t0); if (!s.length) break; int style = (int)c->r;
            CTLineRef l = line_of(s, c->p, style & 7, col); double as, de, w = CTLineGetTypographicBounds(l, &as, &de, NULL);
            if (w > c->w + 0.5 && c->w > 0) { CTLineRef dots = line_of(@"…", c->p, style & 7, col), cut = CTLineCreateTruncatedLine(l, c->w, kCTLineTruncationEnd, dots); CFRelease(dots); if (!cut) { CFRelease(l); break; } CFRelease(l); l = cut; w = CTLineGetTypographicBounds(l, &as, &de, NULL); }
            int al = style >> 3; double x = al == 1 ? c->x + (c->w - w) / 2 : al == 2 ? c->x + c->w - w : c->x;
            CGContextSetTextMatrix(g, CGAffineTransformMakeScale(1, -1)); CGContextSetTextPosition(g, x, c->y + (c->h + as - de) / 2); CTLineDraw(l, g); CFRelease(l); break; }
        case 5: { NSImage *m = symbol(str(text + c->t0, c->t1 - c->t0), c->p, [NSColor colorWithCGColor:col]); if (m) { CGSize z = m.size; [m drawInRect:CGRectMake(c->x + (c->w - z.width) / 2, c->y + (c->h - z.height) / 2, z.width, z.height) fromRect:NSZeroRect operation:NSCompositingOperationSourceOver fraction:1 respectFlipped:YES hints:nil]; } break; }
        case 6: if (c->t0 < g_art.count) [g_art[c->t0] drawInRect:r fromRect:NSZeroRect operation:NSCompositingOperationSourceOver fraction:(c->color & 255) / 255.0 respectFlipped:YES hints:nil]; break;
        case 7: CGContextSetStrokeColorWithColor(g, col); CGContextSetLineWidth(g, c->p); CGContextSetLineCap(g, c->r > 0 ? kCGLineCapRound : kCGLineCapButt); CGContextBeginPath(g); CGContextMoveToPoint(g, c->x, c->y); CGContextAddLineToPoint(g, c->w, c->h); CGContextStrokePath(g); break;
        case 8: CGContextSaveGState(g); round_path(g, r, c->r); CGContextClip(g); break;
        case 9: CGContextRestoreGState(g); break;
        case 10: { // waveform: t0 = first sample, t1 = how many, p = loudness
            uint32_t used = atomic_load(&g_filled); double per = c->w > 0 ? c->t1 / c->w : 0, mid = c->y + c->h / 2; CGContextSetFillColorWithColor(g, col);
            CGRect vis = CGContextGetClipBoundingBox(g);
            for (float x = MAX(0, floorf(CGRectGetMinX(vis) - c->x)); x < c->w && c->x + x < CGRectGetMaxX(vis); x += 1) { uint32_t a = c->t0 + (uint32_t)(x * per), b = c->t0 + (uint32_t)((x + 1) * per), step = MAX(1u, (b - a) / 48); float top = 0; for (uint32_t k = a; k <= b && k < used; k += step) top = fmaxf(top, fabsf(g_pool[k])); float h = MAX(1, MIN(1, top * c->p) * c->h); CGContextFillRect(g, CGRectMake(c->x + x, mid - h / 2, 0.8, h)); } break; }
        case 11: CGContextSaveGState(g); CGContextSetShadowWithColor(g, CGSizeMake(0, -c->p / 3 * scale), c->p * scale, col); CGContextSetFillColorWithColor(g, CGColorGetConstantColor(kCGColorBlack)); round_path(g, r, c->r); CGContextFillPath(g); CGContextRestoreGState(g); break;
        case 12: CGContextSetStrokeColorWithColor(g, col); CGContextSetLineWidth(g, c->p); CGContextSetLineCap(g, kCGLineCapRound); CGContextBeginPath(g); CGContextAddArc(g, c->x, c->y, c->w, c->h, c->r, 0); CGContextStrokePath(g); break;
        case 13: CGContextSetFillColorWithColor(g, col); CGContextBeginPath(g); CGContextMoveToPoint(g, c->x, c->y); CGContextAddLineToPoint(g, c->w, c->h); CGContextAddLineToPoint(g, c->r, c->p); CGContextClosePath(g); CGContextFillPath(g); break;
        }
        CGColorRelease(col);
    }
    [NSGraphicsContext restoreGraphicsState]; CGImageRef out = CGBitmapContextCreateImage(g); CGContextRelease(g); return out;
}
static void paint_panel(Panel *p) {
    Cmd *cmds; uint8_t *text; size_t n; CGRect f; float s;
    @synchronized (p) { p->queued = false; n = p->n; cmds = malloc(n * sizeof(Cmd) + 1); memcpy(cmds, p->cmds, n * sizeof(Cmd)); text = malloc(p->tn + 1); memcpy(text, p->text, p->tn); f = p->frame; s = p->scale; }
    CGImageRef m = paint(cmds, n, text, f.size, s); free(cmds); free(text);
    dispatch_async(dispatch_get_main_queue(), ^{ [CATransaction begin]; [CATransaction setDisableActions:YES]; p->layer.contentsScale = s; p->layer.contents = (__bridge id)m; p->layer.frame = f; [CATransaction commit]; CGImageRelease(m); });
}
void sh_panel(uint32_t id, float x, float y, float w, float h, const Cmd *cmds, size_t n, const uint8_t *text, size_t tn) { @autoreleasepool {
    Panel *p = g_panels[@(id)]; CGRect f = CGRectMake(x, y, w, h); bool new = !p;
    if (new) { p = [Panel new]; p->layer = [CALayer layer]; p->layer.zPosition = id; p->layer.contentsGravity = kCAGravityTopLeft; g_panels[@(id)] = p; CALayer *l = p->layer; dispatch_async(dispatch_get_main_queue(), ^{ [CATransaction begin]; [CATransaction setDisableActions:YES]; l.frame = f; [g_view.layer addSublayer:l]; [CATransaction commit]; }); }
    p->seen = g_frame;
    bool same = !new && p->n == n && p->tn == tn && CGSizeEqualToSize(p->frame.size, f.size) && p->scale == g_scale && !memcmp(p->cmds, cmds, n * sizeof(Cmd)) && !memcmp(p->text, text, tn);
    if (same) { if (!CGPointEqualToPoint(p->frame.origin, f.origin)) { @synchronized (p) { p->frame = f; } CALayer *l = p->layer; dispatch_async(dispatch_get_main_queue(), ^{ [CATransaction begin]; [CATransaction setDisableActions:YES]; l.frame = f; [CATransaction commit]; }); } return; }
    bool go;
    @synchronized (p) { free(p->cmds); free(p->text); p->cmds = malloc(n * sizeof(Cmd) + 1); memcpy(p->cmds, cmds, n * sizeof(Cmd)); p->text = malloc(tn + 1); memcpy(p->text, text, tn); p->n = n; p->tn = tn; p->frame = f; p->scale = g_scale; go = !p->queued; p->queued = true; }
    if (go) dispatch_async(g_paint, ^{ @autoreleasepool { paint_panel(p); } });
} }

// ---- Accessibility: every control the app draws is told to VoiceOver ---------------------------

@interface Control : NSAccessibilityElement @property uint32_t ident; @end
@implementation Control
- (BOOL)accessibilityPerformPress { push((Ev){ .kind = EV_PRESS, .a = self.ident }, nil); return YES; }
- (BOOL)accessibilityPerformIncrement { push((Ev){ .kind = EV_ADJUST, .a = self.ident, .x = 1 }, nil); return YES; }
- (BOOL)accessibilityPerformDecrement { push((Ev){ .kind = EV_ADJUST, .a = self.ident, .x = -1 }, nil); return YES; }
@end
static NSMutableDictionary<NSNumber *, Control *> *g_controls; static NSArray *g_children;

static void tell(Acc *list, size_t n, uint8_t *text) {
    NSMutableArray *kids = [NSMutableArray new]; NSMutableDictionary *next = [NSMutableDictionary new];
    for (size_t i = 0; i < n; i++) {
        Acc a = list[i]; Control *c = g_controls[@(a.id)] ?: [Control new]; if (next[@(a.id)]) continue;
        c.ident = a.id; c.accessibilityParent = g_view;
        c.accessibilityRole = @[NSAccessibilityButtonRole, NSAccessibilityCheckBoxRole, NSAccessibilitySliderRole, NSAccessibilityStaticTextRole, NSAccessibilityPopUpButtonRole][a.role < 5 ? a.role : 0];
        NSString *label = str(text + a.t0, a.t1 - a.t0), *value = str(text + a.v0, a.v1 - a.v0);
        c.accessibilityLabel = label; c.accessibilityValue = a.role == 1 ? @(a.on != 0) : a.role == 3 ? label : value.length ? value : nil; c.accessibilitySelected = a.on != 0; c.accessibilityEnabled = YES;
        c.accessibilityFrameInParentSpace = NSMakeRect(a.x, g_view.bounds.size.height - a.y - a.h, a.w, a.h);
        next[@(a.id)] = c; [kids addObject:c];
    }
    g_controls = next; g_children = kids;
}

// ---- Text fields, placed over the drawing -----------------------------------------------------

@interface Field : NSSearchField <NSSearchFieldDelegate> @property uint32_t ident, seen; @end
@implementation Field
- (void)controlTextDidChange:(NSNotification *)n { push((Ev){ .kind = EV_FIELD, .a = self.ident }, self.stringValue); }
- (BOOL)control:(NSControl *)c textView:(NSTextView *)t doCommandBySelector:(SEL)s {
    if (s == @selector(insertNewline:)) { push((Ev){ .kind = EV_FIELD_END, .a = self.ident, .b = 1 }, self.stringValue); [g_win makeFirstResponder:g_view]; return YES; }
    if (s == @selector(cancelOperation:)) { self.stringValue = @""; push((Ev){ .kind = EV_FIELD, .a = self.ident }, @""); [g_win makeFirstResponder:g_view]; return YES; }
    return NO;
}
@end
static NSMutableDictionary<NSNumber *, Field *> *g_fields;
void sh_field(uint32_t id, float x, float y, float w, float h, const uint8_t *p, size_t n) { NSString *hint = str(p, n); uint32_t frame = g_frame;
    dispatch_async(dispatch_get_main_queue(), ^{ Field *f = g_fields[@(id)];
        if (!f) { f = [Field new]; f.ident = id; f.delegate = f; f.placeholderString = hint; f.controlSize = NSControlSizeLarge; f.wantsLayer = YES; f.layer.zPosition = 500; g_fields[@(id)] = f; [g_view addSubview:f]; }
        f.seen = frame; f.hidden = NO; NSRect r = NSMakeRect(x, y, w, h); if (!NSEqualRects(f.frame, r)) f.frame = r; }); }
void sh_field_clear(uint32_t id) { dispatch_async(dispatch_get_main_queue(), ^{ g_fields[@(id)].stringValue = @""; }); }
void sh_field_focus(uint32_t id) { dispatch_async(dispatch_get_main_queue(), ^{ if (g_fields[@(id)]) [g_win makeFirstResponder:g_fields[@(id)]]; }); }

void sh_begin(void) { g_frame++; }
/// Ends a frame: panels and fields that were not drawn this time go away, and VoiceOver hears about the rest.
void sh_commit(const Acc *acc, size_t n, const uint8_t *text, size_t tn) { @autoreleasepool {
    for (NSNumber *k in g_panels.allKeys) { Panel *p = g_panels[k]; if (p->seen != g_frame) { [g_panels removeObjectForKey:k]; CALayer *l = p->layer; dispatch_async(g_paint, ^{ dispatch_async(dispatch_get_main_queue(), ^{ [l removeFromSuperlayer]; }); }); } }
    static Acc *last; static size_t ln, ltn; static uint8_t *lt; uint32_t frame = g_frame;
    dispatch_async(dispatch_get_main_queue(), ^{ for (Field *f in g_fields.allValues) if (f.seen < frame && !f.hidden) { f.hidden = YES; } });
    if (last && ln == n && ltn == tn && !memcmp(last, acc, n * sizeof(Acc)) && !memcmp(lt, text, tn)) return;
    free(last); free(lt); last = malloc(n * sizeof(Acc) + 1); memcpy(last, acc, n * sizeof(Acc)); lt = malloc(tn + 1); memcpy(lt, text, tn); ln = n; ltn = tn;
    Acc *a = malloc(n * sizeof(Acc) + 1); memcpy(a, acc, n * sizeof(Acc)); uint8_t *t = malloc(tn + 1); memcpy(t, text, tn);
    dispatch_async(dispatch_get_main_queue(), ^{ tell(a, n, t); free(a); free(t); });
} }

// ---- The window -------------------------------------------------------------------------------

static NSEvent *g_down; static NSCursor *g_cursor;
static uint32_t mods_of(NSEventModifierFlags f) { return (f & NSEventModifierFlagShift ? 1 : 0) | (f & NSEventModifierFlagControl ? 2 : 0) | (f & NSEventModifierFlagOption ? 4 : 0) | (f & NSEventModifierFlagCommand ? 8 : 0); }
@interface Canvas : NSView <NSWindowDelegate, NSDraggingDestination> @end
@implementation Canvas
- (BOOL)isFlipped { return YES; } - (BOOL)acceptsFirstResponder { return YES; } - (BOOL)acceptsFirstMouse:(NSEvent *)e { return YES; } - (BOOL)mouseDownCanMoveWindow { return NO; }
- (void)mouse:(NSEvent *)e kind:(uint32_t)k button:(uint32_t)b { NSPoint p = [self convertPoint:e.locationInWindow fromView:nil]; push((Ev){ .kind = k, .a = b, .b = k == EV_MOVE ? 0 : (uint32_t)e.clickCount, .c = mods_of(e.modifierFlags), .x = p.x, .y = p.y }, nil); }
- (void)mouseDown:(NSEvent *)e { g_down = e; if (self.window.firstResponder != self) [self.window makeFirstResponder:self]; [self mouse:e kind:EV_DOWN button:0]; }
- (void)rightMouseDown:(NSEvent *)e { [self mouse:e kind:EV_DOWN button:1]; } - (void)rightMouseUp:(NSEvent *)e { [self mouse:e kind:EV_UP button:1]; }
- (void)mouseUp:(NSEvent *)e { [self mouse:e kind:EV_UP button:0]; } - (void)mouseMoved:(NSEvent *)e { [self mouse:e kind:EV_MOVE button:0]; } - (void)mouseDragged:(NSEvent *)e { [self mouse:e kind:EV_MOVE button:0]; }
- (void)mouseExited:(NSEvent *)e { push((Ev){ .kind = EV_MOVE, .x = -1, .y = -1 }, nil); }
- (void)scrollWheel:(NSEvent *)e { NSPoint p = [self convertPoint:e.locationInWindow fromView:nil]; float k = e.hasPreciseScrollingDeltas ? 1 : 24; push((Ev){ .kind = EV_WHEEL, .c = mods_of(e.modifierFlags), .x = p.x, .y = p.y, .z = e.scrollingDeltaX * k, .w = e.scrollingDeltaY * k }, nil); }
- (void)magnifyWithEvent:(NSEvent *)e { NSPoint p = [self convertPoint:e.locationInWindow fromView:nil]; push((Ev){ .kind = EV_PINCH, .x = p.x, .y = p.y, .z = e.magnification }, nil); }
- (void)keyDown:(NSEvent *)e { push((Ev){ .kind = EV_KEY, .a = e.keyCode, .b = e.isARepeat, .c = mods_of(e.modifierFlags) }, nil); }
- (void)keyUp:(NSEvent *)e { push((Ev){ .kind = EV_KEYUP, .a = e.keyCode, .c = mods_of(e.modifierFlags) }, nil); }
- (void)flagsChanged:(NSEvent *)e { push((Ev){ .kind = EV_MODS, .c = mods_of(e.modifierFlags) }, nil); }
- (void)resetCursorRects { if (g_cursor) [self addCursorRect:self.bounds cursor:g_cursor]; }
// The window buttons sit on the same line as the control bar's own.
- (void)line_up { NSWindow *w = self.window; if (!w || w.styleMask & NSWindowStyleMaskFullScreen) return; for (int i = 0; i < 3; i++) { NSButton *b = [w standardWindowButton:(NSWindowButton)i]; NSView *s = b.superview; if (!b || !s) continue; NSPoint p = [s convertPoint:NSMakePoint(0, w.contentView.frame.size.height - 32) fromView:nil]; NSRect f = b.frame; f.origin.y = round(p.y - f.size.height / 2); if (fabs(f.origin.y - b.frame.origin.y) > .4) [b setFrameOrigin:f.origin]; } }
- (void)windowDidExitFullScreen:(NSNotification *)n { [self line_up]; }
- (void)windowDidBecomeKey:(NSNotification *)n { [self line_up]; }
- (void)windowDidUpdate:(NSNotification *)n { [self line_up]; }
- (void)setFrameSize:(NSSize)s { [super setFrameSize:s]; [self line_up]; push((Ev){ .kind = EV_SIZE, .x = s.width, .y = s.height }, nil); }
- (void)viewDidChangeBackingProperties { g_scale = self.window.backingScaleFactor ?: 2; push((Ev){ .kind = EV_SIZE, .x = self.bounds.size.width, .y = self.bounds.size.height }, nil); }
- (void)viewDidChangeEffectiveAppearance { push((Ev){ .kind = EV_THEME }, nil); }
- (BOOL)windowShouldClose:(NSWindow *)w { push((Ev){ .kind = EV_QUIT }, nil); return NO; }
- (void)windowDidResignKey:(NSNotification *)n { push((Ev){ .kind = EV_BLUR }, nil); }
- (NSDragOperation)draggingEntered:(id<NSDraggingInfo>)i { return NSDragOperationCopy; }
- (BOOL)performDragOperation:(id<NSDraggingInfo>)i { NSPoint p = [self convertPoint:i.draggingLocation fromView:nil]; for (NSURL *u in [i.draggingPasteboard readObjectsForClasses:@[NSURL.class] options:@{ NSPasteboardURLReadingFileURLsOnlyKey: @YES }]) push((Ev){ .kind = EV_OPEN, .b = 1, .x = p.x, .y = p.y }, u.path); return YES; }
- (BOOL)isAccessibilityElement { return NO; } - (NSArray *)accessibilityChildren { return [g_children ?: @[] arrayByAddingObjectsFromArray:super.accessibilityChildren ?: @[]]; }
- (id)accessibilityHitTest:(NSPoint)p { for (Control *c in g_children) if (NSPointInRect(p, c.accessibilityFrame)) return c; return [super accessibilityHitTest:p]; }
@end

void sh_drag_window(uint32_t clicks) { dispatch_async(dispatch_get_main_queue(), ^{ if (clicks == 2) [g_win performZoom:nil]; else if (g_down && NSEvent.pressedMouseButtons & 1) { NSEvent *e = g_down; [g_win performWindowDragWithEvent:e]; } }); }
void sh_cursor(uint32_t k) { static uint32_t now; if (k == now) return; now = k; dispatch_async(dispatch_get_main_queue(), ^{ g_cursor = k == 1 ? NSCursor.resizeLeftRightCursor : k == 2 ? NSCursor.resizeUpDownCursor : k == 3 ? NSCursor.pointingHandCursor : k == 4 ? NSCursor.openHandCursor : k == 5 ? NSCursor.crosshairCursor : NSCursor.arrowCursor; [g_cursor set]; [g_win invalidateCursorRectsForView:g_view]; }); }
void sh_title(const uint8_t *p, size_t n, const uint8_t *path, size_t pn, uint32_t edited) { NSString *t = str(p, n), *u = str(path, pn); dispatch_async(dispatch_get_main_queue(), ^{ g_win.title = t; g_win.representedURL = nil; g_win.documentEdited = edited; }); }
/// 0 follows the Mac, 1 light, 2 dark. Returns 1 when the window ends up dark.
uint32_t sh_theme(uint32_t want) { __block uint32_t dark; dispatch_sync(dispatch_get_main_queue(), ^{ NSApp.appearance = want == 0 ? nil : [NSAppearance appearanceNamed:want == 2 ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua]; dark = [[NSApp.effectiveAppearance bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]] isEqual:NSAppearanceNameDarkAqua]; }); return dark; }

// ---- Menus, dialogs, settings and files -------------------------------------------------------

@interface Picker : NSObject @end
@implementation Picker
- (void)pick:(NSMenuItem *)i {
    NSResponder *r = g_win.firstResponder; SEL s = NULL;   // a text field keeps its own copy, paste and undo
    if ([r isKindOfClass:NSText.class]) { NSString *t = i.title; if ([t hasPrefix:@"Undo"]) { [((NSText *)r).undoManager undo]; return; } if ([t hasPrefix:@"Redo"]) { [((NSText *)r).undoManager redo]; return; }
        s = [t isEqual:@"Cut"] ? @selector(cut:) : [t isEqual:@"Copy"] ? @selector(copy:) : [t isEqual:@"Paste"] ? @selector(paste:) : [t isEqual:@"Select All"] ? @selector(selectAll:) : NULL; if (s) { [NSApp sendAction:s to:r from:i]; return; } }
    push((Ev){ .kind = EV_MENU, .a = (uint32_t)i.tag }, nil);
}
- (void)popup:(NSMenuItem *)i { push((Ev){ .kind = EV_POPUP, .a = (uint32_t)(i.tag >> 16), .b = (uint32_t)i.tag & 0xffff }, nil); }
@end
static Picker *g_picker;
/// One entry a line. "#Title" starts a menu, "-" is a line, otherwise "id|title|keys|state": keys such as "cmd+shift+z", state 1 = ticked, 2 = not available.
void sh_menus(const uint8_t *p, size_t n) { NSString *spec = str(p, n); dispatch_async(dispatch_get_main_queue(), ^{
    NSMenu *bar = [NSMenu new]; NSMenuItem *ai = [bar addItemWithTitle:@"" action:nil keyEquivalent:@""]; NSMenu *app = [NSMenu new]; ai.submenu = app;
    [app addItemWithTitle:@"About Fruit Band" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""]; [app addItem:NSMenuItem.separatorItem];
    [app addItemWithTitle:@"Hide Fruit Band" action:@selector(hide:) keyEquivalent:@"h"]; NSMenuItem *o = [app addItemWithTitle:@"Hide Others" action:@selector(hideOtherApplications:) keyEquivalent:@"h"]; o.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagOption;
    [app addItemWithTitle:@"Show All" action:@selector(unhideAllApplications:) keyEquivalent:@""]; [app addItem:NSMenuItem.separatorItem];
    NSMenu *m = app;
    for (NSString *l in [spec componentsSeparatedByString:@"\n"]) {
        if (!l.length) continue;
        if ([l hasPrefix:@"#"]) { m = [[NSMenu alloc] initWithTitle:[l substringFromIndex:1]]; m.autoenablesItems = NO; NSMenuItem *i = [bar addItemWithTitle:m.title action:nil keyEquivalent:@""]; i.submenu = m; if ([m.title isEqual:@"Window"]) NSApp.windowsMenu = m; if ([m.title isEqual:@"Help"]) NSApp.helpMenu = m; continue; }
        if ([l isEqual:@"-"]) { [m addItem:NSMenuItem.separatorItem]; continue; }
        NSArray *f = [l componentsSeparatedByString:@"|"]; if (f.count < 4) continue; NSMutableArray *k = [[f[2] componentsSeparatedByString:@"+"] mutableCopy]; NSString *key = k.lastObject; [k removeLastObject];
        if ([key isEqual:@"left"]) key = [NSString stringWithFormat:@"%C", (unichar)NSLeftArrowFunctionKey]; else if ([key isEqual:@"right"]) key = [NSString stringWithFormat:@"%C", (unichar)NSRightArrowFunctionKey]; else if ([key isEqual:@"delete"]) key = @"\b"; else if ([key isEqual:@"plus"]) key = @"+";
        NSMenuItem *i = [m addItemWithTitle:f[1] action:@selector(pick:) keyEquivalent:key]; i.target = g_picker; i.tag = [f[0] intValue];
        i.keyEquivalentModifierMask = ([k containsObject:@"cmd"] ? NSEventModifierFlagCommand : 0) | ([k containsObject:@"shift"] ? NSEventModifierFlagShift : 0) | ([k containsObject:@"opt"] ? NSEventModifierFlagOption : 0) | ([k containsObject:@"ctrl"] ? NSEventModifierFlagControl : 0);
        i.state = [f[3] intValue] == 1; i.enabled = [f[3] intValue] != 2;
    }
    [app addItem:NSMenuItem.separatorItem]; [app addItemWithTitle:@"Quit Fruit Band" action:@selector(terminate:) keyEquivalent:@"q"];
    NSApp.mainMenu = bar; }); }
/// A menu at a point: one entry a line, "*" in front of the ticked one, "-" for a line. The answer comes as an event with `tag` and the line number.
void sh_popup(uint32_t tag, float x, float y, const uint8_t *p, size_t n) { NSString *spec = str(p, n);
    if (rough()) { push((Ev){ .kind = EV_POPUP, .a = tag, .b = arc4random_uniform((uint32_t)[spec componentsSeparatedByString:@"\n"].count) }, nil); return; }
    dispatch_async(dispatch_get_main_queue(), ^{
    NSMenu *m = [NSMenu new]; m.autoenablesItems = NO; m.font = [NSFont menuFontOfSize:14]; int k = 0; NSMenuItem *on = nil;
    for (NSString *l in [spec componentsSeparatedByString:@"\n"]) { if ([l isEqual:@"-"]) { [m addItem:NSMenuItem.separatorItem]; k++; continue; } bool t = [l hasPrefix:@"*"]; NSMenuItem *i = [m addItemWithTitle:t ? [l substringFromIndex:1] : l action:@selector(popup:) keyEquivalent:@""]; i.target = g_picker; i.tag = (NSInteger)tag << 16 | k++; i.state = t; if (t) on = i; }
    [m popUpMenuPositioningItem:on atLocation:NSMakePoint(x, y) inView:g_view]; }); }

static NSArray *types(NSString *ext) { NSMutableArray *a = [NSMutableArray new]; for (NSString *x in [ext componentsSeparatedByString:@","]) { UTType *t = [x isEqual:@"audio"] ? UTTypeAudio : [x isEqual:@"fruitband"] ? ([UTType typeWithIdentifier:@"online.fruitlabs.band.song"] ?: [UTType typeWithFilenameExtension:x conformingToType:UTTypePackage]) : [UTType typeWithFilenameExtension:x]; if (t) [a addObject:t]; } return a; }
void sh_open_dialog(uint32_t tag, const uint8_t *p, size_t n) { NSString *ext = str(p, n); if (rough()) { NSString *f = [support() stringByAppendingPathComponent:[@"rough." stringByAppendingString:[[ext componentsSeparatedByString:@","][0] isEqual:@"audio"] ? @"wav" : [ext componentsSeparatedByString:@","][0]]]; bool y = [NSFileManager.defaultManager fileExistsAtPath:f]; push((Ev){ .kind = EV_DIALOG, .a = tag, .b = y }, y ? f : @""); return; } dispatch_async(dispatch_get_main_queue(), ^{ NSOpenPanel *o = [NSOpenPanel openPanel]; o.allowedContentTypes = types(ext); [o beginSheetModalForWindow:g_win completionHandler:^(NSModalResponse r) { push((Ev){ .kind = EV_DIALOG, .a = tag, .b = r == NSModalResponseOK }, r == NSModalResponseOK ? o.URL.path : @""); }]; }); }
void sh_save_dialog(uint32_t tag, const uint8_t *name, size_t nn, const uint8_t *p, size_t n) { NSString *ext = str(p, n), *nm = str(name, nn); if (rough()) { push((Ev){ .kind = EV_DIALOG, .a = tag, .b = 1 }, [support() stringByAppendingPathComponent:[@"rough." stringByAppendingString:[ext componentsSeparatedByString:@","][0]]]); return; } dispatch_async(dispatch_get_main_queue(), ^{ NSSavePanel *o = [NSSavePanel savePanel]; o.allowedContentTypes = types(ext); o.nameFieldStringValue = nm; o.canCreateDirectories = YES; [o beginSheetModalForWindow:g_win completionHandler:^(NSModalResponse r) { push((Ev){ .kind = EV_DIALOG, .a = tag, .b = r == NSModalResponseOK }, r == NSModalResponseOK ? o.URL.path : @""); }]; }); }
/// A question with up to three buttons separated by "|". With `input`, also a line to type in. Answer: b = button number from 1, and the text.
void sh_ask(uint32_t tag, const uint8_t *title, size_t tn, const uint8_t *body, size_t bn, const uint8_t *buttons, size_t kn, const uint8_t *input, size_t in) {
    NSString *t = str(title, tn), *b = str(body, bn), *k = str(buttons, kn), *v = str(input, in);
    if (rough()) { push((Ev){ .kind = EV_DIALOG, .a = tag, .b = 1 + arc4random_uniform((uint32_t)[k componentsSeparatedByString:@"|"].count) }, v); return; }
    dispatch_async(dispatch_get_main_queue(), ^{ NSAlert *a = [NSAlert new]; a.messageText = t; a.informativeText = b; for (NSString *x in [k componentsSeparatedByString:@"|"]) [a addButtonWithTitle:x]; NSTextField *f = nil;
        if (v.length) { f = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 260, 24)]; f.stringValue = v; a.accessoryView = f; a.window.initialFirstResponder = f; }
        [a beginSheetModalForWindow:g_win completionHandler:^(NSModalResponse r) { push((Ev){ .kind = EV_DIALOG, .a = tag, .b = (uint32_t)(r - NSAlertFirstButtonReturn + 1) }, f ? f.stringValue : @""); }]; }); }

static NSString *support(void) { NSString *h = NSProcessInfo.processInfo.environment[@"SWARA_HOME"]; NSString *d = h ?: [NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES)[0] stringByAppendingPathComponent:@"Fruit Band"]; [NSFileManager.defaultManager createDirectoryAtPath:d withIntermediateDirectories:YES attributes:nil error:nil]; return d; }
/// The person's own folder; tests give another one, so they never touch real settings.
static NSString *home(void) { return NSProcessInfo.processInfo.environment[@"SWARA_USER"] ?: NSHomeDirectory(); }
static NSString *place(const uint8_t *p, size_t n) { NSString *s = str(p, n); if ([s hasPrefix:@"~/"]) return [home() stringByAppendingPathComponent:[s substringFromIndex:2]]; return [s hasPrefix:@"/"] ? s : [support() stringByAppendingPathComponent:s]; }
/// Reads a file; a name without a slash in front lives in the app's own folder. Returns its size even when it does not fit.
uint32_t sh_read(const uint8_t *p, size_t n, uint8_t *out, size_t on) { @autoreleasepool { NSData *d = [NSData dataWithContentsOfFile:place(p, n)]; if (d.length <= on) memcpy(out, d.bytes, d.length); return (uint32_t)d.length; } }
/// Writes a whole file or nothing.
uint32_t sh_write(const uint8_t *p, size_t n, const uint8_t *data, size_t dn) { @autoreleasepool { NSString *f = place(p, n); [NSFileManager.defaultManager createDirectoryAtPath:f.stringByDeletingLastPathComponent withIntermediateDirectories:YES attributes:nil error:nil]; NSError *e; bool good = [[NSData dataWithBytes:data length:dn] writeToFile:f options:NSDataWritingAtomic error:&e]; if (!good) NSLog(@"Fruit Band: %@", e); return good; } }
void sh_reveal(const uint8_t *p, size_t n) { if (testing()) return; NSString *s = str(p, n); dispatch_async(dispatch_get_main_queue(), ^{ [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[[NSURL fileURLWithPath:s]]]; }); }
void sh_recent(const uint8_t *p, size_t n) { if (testing()) return; NSURL *u = [NSURL fileURLWithPath:str(p, n)]; dispatch_async(dispatch_get_main_queue(), ^{ [NSDocumentController.sharedDocumentController noteNewRecentDocumentURL:u]; }); }
void sh_say(const uint8_t *p, size_t n) { NSString *s = str(p, n); dispatch_async(dispatch_get_main_queue(), ^{ NSAccessibilityPostNotificationWithUserInfo(g_win, NSAccessibilityAnnouncementRequestedNotification, @{ NSAccessibilityAnnouncementKey: s, NSAccessibilityPriorityKey: @(NSAccessibilityPriorityMedium) }); }); }
void sh_log(const uint8_t *p, size_t n) { NSLog(@"Fruit Band: %@", str(p, n)); }
void sh_quit(void) { dispatch_sync(keeper(), ^{}); dispatch_async(dispatch_get_main_queue(), ^{ AudioOutputUnitStop(g_out); exit(0); }); }

static uint32_t give(NSString *s, uint8_t *out, size_t n) { NSData *d = [s dataUsingEncoding:NSUTF8StringEncoding]; if (!d || d.length > n) return 0; memcpy(out, d.bytes, d.length); return (uint32_t)d.length; }
uint32_t sh_device(uint8_t *out, size_t n) { CFStringRef name = NULL; UInt32 s = sizeof name; AudioObjectPropertyAddress a = { kAudioObjectPropertyName, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain }; if (AudioObjectGetPropertyData(out_device(), &a, 0, NULL, &s, &name) || !name) return 0; return give(CFBridgingRelease(name), out, n); }
uint32_t sh_date(uint8_t *out, size_t n) { @autoreleasepool { return give([NSDateFormatter localizedStringFromDate:NSDate.date dateStyle:NSDateFormatterMediumStyle timeStyle:NSDateFormatterShortStyle], out, n); } }
/// Where agents save sound files: "Fruit Band" in the Music folder.
uint32_t sh_folder(uint8_t *out, size_t n) { @autoreleasepool { NSString *d = [home() stringByAppendingPathComponent:@"Music/Fruit Band"]; [NSFileManager.defaultManager createDirectoryAtPath:d withIntermediateDirectories:YES attributes:nil error:nil]; return give(d, out, n); } }
uint32_t sh_program(uint8_t *out, size_t n) { return give(NSBundle.mainBundle.executablePath, out, n); }
void sh_copy(const uint8_t *p, size_t n) { if (testing()) return; NSString *s = str(p, n); dispatch_async(dispatch_get_main_queue(), ^{ [NSPasteboard.generalPasteboard clearContents]; [NSPasteboard.generalPasteboard setString:s forType:NSPasteboardTypeString]; }); }
void sh_open_url(const uint8_t *p, size_t n) { if (testing()) return; NSString *s = str(p, n); dispatch_async(dispatch_get_main_queue(), ^{ [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:s]]; }); }
uint32_t sh_exists(const uint8_t *p, size_t n) { return [NSFileManager.defaultManager fileExistsAtPath:place(p, n)]; }
/// Runs a command the way a terminal would find it. The answer comes as a dialog event: b = 0 when it worked, and what it printed.
void sh_run(uint32_t tag, const uint8_t *p, size_t n) { NSString *c = str(p, n); dispatch_async(dispatch_get_global_queue(0, 0), ^{ @autoreleasepool {
    NSTask *t = [NSTask new]; t.launchPath = NSProcessInfo.processInfo.environment[@"SHELL"] ?: @"/bin/zsh"; t.arguments = @[@"-lic", c]; NSMutableDictionary *env = [NSProcessInfo.processInfo.environment mutableCopy]; env[@"HOME"] = home(); t.environment = env; NSPipe *o = [NSPipe pipe]; t.standardOutput = o; t.standardError = o; t.standardInput = NSFileHandle.fileHandleWithNullDevice;
    NSError *e; if (![t launchAndReturnError:&e]) { push((Ev){ .kind = EV_DIALOG, .a = tag, .b = 1 }, e.localizedDescription); return; }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 25 * NSEC_PER_SEC), dispatch_get_global_queue(0, 0), ^{ if (t.running) [t terminate]; });
    NSData *d = [o.fileHandleForReading readDataToEndOfFile]; [t waitUntilExit]; NSLog(@"Fruit Band: %@: %d", c, t.terminationStatus); push((Ev){ .kind = EV_DIALOG, .a = tag, .b = (uint32_t)t.terminationStatus }, [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding]); } }); }

// ---- AI agents on this computer: a socket only this person can open ----------------------------
// A message is four bytes of length and the text. The agent's side runs this same program with --mcp.

static pthread_mutex_t g_am = PTHREAD_MUTEX_INITIALIZER; static pthread_cond_t g_ac = PTHREAD_COND_INITIALIZER;
static char *g_ask, *g_ans; static uint32_t g_askn, g_ansn; static int g_sock = -1; static _Atomic bool g_agents;
static bool all_in(int f, void *p, size_t n) { for (char *c = p; n;) { ssize_t k = read(f, c, n); if (k <= 0) return false; c += k; n -= k; } return true; }
static bool all_out(int f, const void *p, size_t n) { for (const char *c = p; n;) { ssize_t k = write(f, c, n); if (k <= 0) return false; c += k; n -= k; } return true; }
static bool sock_name(struct sockaddr_un *a) { *a = (struct sockaddr_un){ .sun_family = AF_UNIX }; const char *p = [support() stringByAppendingPathComponent:@"agent.sock"].fileSystemRepresentation; if (strlen(p) >= sizeof a->sun_path) return false; strcpy(a->sun_path, p); return true; }
static void serve(int f) {
    struct timeval t = { 30, 0 }; setsockopt(f, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t); setsockopt(f, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t); int one = 1; setsockopt(f, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one);
    uint32_t n; if (!all_in(f, &n, 4) || n > 1000000) return; char *m = malloc(n + 1); if (!all_in(f, m, n)) { free(m); return; }
    pthread_mutex_lock(&g_am); free(g_ask); g_ask = m; g_askn = n; free(g_ans); g_ans = NULL; push((Ev){ .kind = EV_AGENT }, nil);
    struct timespec w; clock_gettime(CLOCK_REALTIME, &w); w.tv_sec += 30; while (!g_ans && !pthread_cond_timedwait(&g_ac, &g_am, &w)) {}
    char *a = g_ans; uint32_t k = g_ansn; g_ans = NULL; free(g_ask); g_ask = NULL; pthread_mutex_unlock(&g_am);
    if (!a) { a = strdup("-Fruit Band is busy. Try again."); k = (uint32_t)strlen(a); }
    all_out(f, &k, 4) && all_out(f, a, k); free(a);
}
/// Lets agents in, or shuts the door.
uint32_t sh_agents(uint32_t on) {
    struct sockaddr_un a; if (!sock_name(&a)) return 0;
    if (!on) { atomic_store(&g_agents, false); if (g_sock >= 0) { shutdown(g_sock, SHUT_RDWR); close(g_sock); g_sock = -1; } unlink(a.sun_path); return 1; }
    if (g_sock >= 0) return 1;
    int s = socket(AF_UNIX, SOCK_STREAM, 0); unlink(a.sun_path); mode_t old = umask(0177); int bad = bind(s, (struct sockaddr *)&a, sizeof a); umask(old);
    if (bad || listen(s, 8)) { close(s); return 0; }
    g_sock = s; atomic_store(&g_agents, true);
    [[[NSThread alloc] initWithBlock:^{ for (;;) { int f = accept(s, NULL, NULL); if (f < 0) { if (errno == EINTR) continue; break; } uid_t u; gid_t g; if (!getpeereid(f, &u, &g) && u == getuid() && atomic_load(&g_agents)) @autoreleasepool { serve(f); } close(f); } }] start];
    return 1;
}
uint32_t sh_agent_take(uint8_t *out, size_t n) { pthread_mutex_lock(&g_am); uint32_t k = g_ask && g_askn <= n ? g_askn : 0; if (k) memcpy(out, g_ask, k); pthread_mutex_unlock(&g_am); return k; }
void sh_agent_reply(const uint8_t *p, size_t n) { pthread_mutex_lock(&g_am); if (g_ask) { free(g_ans); g_ans = malloc(n + 1); memcpy(g_ans, p, n); g_ansn = (uint32_t)n; pthread_cond_signal(&g_ac); } pthread_mutex_unlock(&g_am); }
/// The agent's side: one question to the running app. When it is closed, it is opened first. 0 when nobody answers.
uint32_t sh_agent_call(const uint8_t *p, size_t n, uint8_t *out, size_t on) { @autoreleasepool {
    struct sockaddr_un a; if (!sock_name(&a)) return 0; uint32_t k = (uint32_t)n, got = 0; int f = -1;
    for (int i = 0; i < 40; i++) {
        f = socket(AF_UNIX, SOCK_STREAM, 0); if (!connect(f, (struct sockaddr *)&a, sizeof a)) break; close(f); f = -1;
        bool open = false; pid_t me = getpid(); for (NSRunningApplication *r in [NSRunningApplication runningApplicationsWithBundleIdentifier:NSBundle.mainBundle.bundleIdentifier]) if (r.processIdentifier != me) open = true;
        if (getenv("SWARA_HOME") || (open && i > 5)) return 0;
        if (i == 0 && !open) { NSTask *t = [NSTask new]; t.launchPath = @"/usr/bin/open"; t.arguments = @[@"-g", NSBundle.mainBundle.bundlePath]; [t launchAndReturnError:nil]; }
        usleep(250000);
    }
    if (f < 0) return 0;
    if (all_out(f, &k, 4) && all_out(f, p, n) && all_in(f, &k, 4) && k <= on && all_in(f, out, k)) got = k;
    close(f); return got;
} }
/// One line from the agent, with a mark at its end. 0 when it has gone.
uint32_t sh_line_in(uint8_t *out, size_t n) { size_t k = 0; int c; while ((c = getc(stdin)) != EOF) { if (c == '\n') { if (k < n) out[k++] = '\n'; return (uint32_t)k; } if (k < n - 1) out[k++] = c; } return 0; }
void sh_line_out(const uint8_t *p, size_t n) { fwrite(p, 1, n, stdout); fputc('\n', stdout); fflush(stdout); }

// ---- A script of events for testing: SWARA_SCRIPT=file ----------------------------------------

static void shot(NSString *path) { dispatch_sync(g_paint, ^{}); dispatch_sync(dispatch_get_main_queue(), ^{ NSSize z = g_view.bounds.size; float s = g_scale; CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB); CGContextRef g = CGBitmapContextCreate(NULL, z.width * s, z.height * s, 8, 0, cs, (CGBitmapInfo)kCGImageAlphaPremultipliedLast);
    CGContextScaleCTM(g, s, s); CGContextTranslateCTM(g, 0, z.height); CGContextScaleCTM(g, 1, -1);
    for (CALayer *l in [g_view.layer.sublayers sortedArrayUsingComparator:^(CALayer *a, CALayer *b) { return a.zPosition < b.zPosition ? NSOrderedAscending : a.zPosition > b.zPosition ? NSOrderedDescending : NSOrderedSame; }]) { if (l.hidden) continue; CGContextSaveGState(g); CGRect f = l.frame; if (l.contents && CFGetTypeID((__bridge CFTypeRef)l.contents) == CGImageGetTypeID()) { CGContextTranslateCTM(g, f.origin.x, f.origin.y + f.size.height); CGContextScaleCTM(g, 1, -1); CGContextDrawImage(g, CGRectMake(0, 0, f.size.width, f.size.height), (__bridge CGImageRef)l.contents); } CGContextRestoreGState(g); }
    for (Field *f in g_fields.allValues) if (!f.hidden) { NSBitmapImageRep *r = [f bitmapImageRepForCachingDisplayInRect:f.bounds]; [f cacheDisplayInRect:f.bounds toBitmapImageRep:r]; CGRect q = f.frame; CGContextSaveGState(g); CGContextTranslateCTM(g, q.origin.x, q.origin.y + q.size.height); CGContextScaleCTM(g, 1, -1); CGContextDrawImage(g, CGRectMake(0, 0, q.size.width, q.size.height), r.CGImage); CGContextRestoreGState(g); }
    CGImageRef m = CGBitmapContextCreateImage(g); NSBitmapImageRep *b = [[NSBitmapImageRep alloc] initWithCGImage:m]; [[b representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:path atomically:YES]; CGImageRelease(m); CGContextRelease(g); CGColorSpaceRelease(cs); }); }
static double footprint(void) { task_vm_info_data_t v; mach_msg_type_number_t c = TASK_VM_INFO_COUNT; return task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&v, &c) ? 0 : v.phys_footprint / 1048576.0; }
static void run_script(NSString *file) { NSString *all = [NSString stringWithContentsOfFile:file encoding:NSUTF8StringEncoding error:nil];
    for (NSString *l in [all componentsSeparatedByString:@"\n"]) { NSArray<NSString *> *w = [l componentsSeparatedByString:@" "]; NSString *c = w[0]; float a = w.count > 1 ? w[1].floatValue : 0, b = w.count > 2 ? w[2].floatValue : 0; uint32_t m = w.count > 3 ? w[3].intValue : 0;
        if ([c isEqual:@"wait"]) usleep(a * 1000); else if ([c isEqual:@"shot"]) shot(w[1]);
        else if ([c isEqual:@"click"] || [c isEqual:@"double"] || [c isEqual:@"right"]) { uint32_t bt = [c isEqual:@"right"], n = [c isEqual:@"double"] ? 2 : 1; push((Ev){ .kind = EV_MOVE, .x = a, .y = b }, nil); usleep(30000); for (uint32_t i = 1; i <= n; i++) { push((Ev){ .kind = EV_DOWN, .a = bt, .b = i, .c = m, .x = a, .y = b }, nil); usleep(40000); push((Ev){ .kind = EV_UP, .a = bt, .b = i, .c = m, .x = a, .y = b }, nil); usleep(40000); } }
        else if ([c isEqual:@"down"]) push((Ev){ .kind = EV_DOWN, .b = 1, .c = m, .x = a, .y = b }, nil); else if ([c isEqual:@"move"]) push((Ev){ .kind = EV_MOVE, .c = m, .x = a, .y = b }, nil); else if ([c isEqual:@"up"]) push((Ev){ .kind = EV_UP, .b = 1, .c = m, .x = a, .y = b }, nil);
        else if ([c isEqual:@"key"]) push((Ev){ .kind = EV_KEY, .a = a, .c = b }, nil); else if ([c isEqual:@"keyup"]) push((Ev){ .kind = EV_KEYUP, .a = a }, nil); else if ([c isEqual:@"menu"]) push((Ev){ .kind = EV_MENU, .a = a }, nil); else if ([c isEqual:@"pick"]) push((Ev){ .kind = EV_POPUP, .a = a, .b = b }, nil);
        else if ([c isEqual:@"wheel"]) push((Ev){ .kind = EV_WHEEL, .x = a, .y = b, .z = w[3].floatValue, .w = w[4].floatValue }, nil); else if ([c isEqual:@"midi"]) push((Ev){ .kind = EV_MIDI, .a = a, .b = b, .c = m }, nil); else if ([c isEqual:@"answer"]) push((Ev){ .kind = EV_DIALOG, .a = a, .b = b }, w.count > 3 ? [[w subarrayWithRange:NSMakeRange(3, w.count - 3)] componentsJoinedByString:@" "] : @"");
        else if ([c isEqual:@"size"]) dispatch_sync(dispatch_get_main_queue(), ^{ [g_win setContentSize:NSMakeSize(a, b)]; });
        else if ([c isEqual:@"search"]) dispatch_sync(dispatch_get_main_queue(), ^{ Field *f = g_fields[@1]; f.stringValue = w.count > 1 ? [l substringFromIndex:7] : @""; [f controlTextDidChange:[NSNotification notificationWithName:@"" object:nil]]; });
        else if ([c isEqual:@"field"]) push((Ev){ .kind = EV_FIELD, .a = a }, w.count > 2 ? w[2] : @""); else if ([c isEqual:@"controls"]) dispatch_sync(dispatch_get_main_queue(), ^{ for (Control *k in g_children) fprintf(stderr, "control %u %s [%s] %s\n", k.ident, k.accessibilityRole.UTF8String, k.accessibilityLabel.UTF8String, [k.accessibilityValue description].UTF8String ?: ""); });
        else if ([c isEqual:@"exit"]) { fprintf(stderr, "sound %.1f%% busy, worst %.0f%%, %u late; app %.0f rounds, %.0f over 30 ms, %.0f working, slowest %.1f ms, memory %.0f MB\n", 100 * g_busy / g_time, 100 * g_worst, g_late, g_rounds, g_gaps, g_frames, g_slow * 1000, footprint()); exit(0); } } }

// ---- Start ------------------------------------------------------------------------------------

@interface App : NSObject <NSApplicationDelegate> @end
@implementation App
- (void)applicationDidFinishLaunching:(NSNotification *)n {
    NSRect scr = NSScreen.mainScreen.visibleFrame; g_scale = NSScreen.mainScreen.backingScaleFactor;
    g_win = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, MIN(1680, scr.size.width * 0.94), MIN(1020, scr.size.height * 0.94)) styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable | NSWindowStyleMaskFullSizeContentView backing:NSBackingStoreBuffered defer:NO];
    g_win.titlebarAppearsTransparent = YES; g_win.titleVisibility = NSWindowTitleHidden; g_win.minSize = NSMakeSize(1120, 720); g_win.collectionBehavior = NSWindowCollectionBehaviorFullScreenPrimary; g_win.releasedWhenClosed = NO; g_win.title = @"Fruit Band"; g_win.tabbingMode = NSWindowTabbingModeDisallowed;
    NSToolbar *tb = [[NSToolbar alloc] initWithIdentifier:@"swara"]; g_win.toolbar = tb; g_win.toolbarStyle = NSWindowToolbarStyleUnified;   // gives the window buttons room in the control bar
    Canvas *v = [[Canvas alloc] initWithFrame:NSMakeRect(0, 0, 100, 100)]; v.wantsLayer = YES; v.layer.geometryFlipped = NO; g_view = v; g_win.contentView = v; g_win.delegate = v; [v registerForDraggedTypes:@[NSPasteboardTypeFileURL]];
    [v addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect options:NSTrackingMouseMoved | NSTrackingMouseEnteredAndExited | NSTrackingActiveInKeyWindow | NSTrackingInVisibleRect owner:v userInfo:nil]];
    [g_win center]; if (!getenv("SWARA_SCRIPT")) [g_win setFrameAutosaveName:@"main"];
    // While Command is down, AppKit does not deliver key-ups; notes would hang.
    [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyUp handler:^NSEvent *(NSEvent *e) { if (e.modifierFlags & NSEventModifierFlagCommand) [g_view keyUp:e]; return e; }];
    g_art = [NSMutableArray new]; for (int i = 0;; i++) { NSString *p = [NSBundle.mainBundle pathForResource:[NSString stringWithFormat:@"%d", i] ofType:@"svg" inDirectory:@"art"]; NSImage *m = p ? [[NSImage alloc] initWithContentsOfFile:p] : nil; if (!m) break; [g_art addObject:m]; }
    start_sound(); start_midi();
    [g_win makeFirstResponder:v]; if (testing()) [g_win orderBack:nil]; else { [g_win makeKeyAndOrderFront:nil]; [NSApp activateIgnoringOtherApps:YES]; }
    push((Ev){ .kind = EV_SIZE, .x = v.bounds.size.width, .y = v.bounds.size.height }, nil);
    NSThread *t = [[NSThread alloc] initWithBlock:^{ swa_thread_enter(); swe_thread_enter();
        // If the app ever stops on an error, it starts again from the song it kept a moment ago.
        for (int i = 0; i < 5; i++) { uint32_t done = swara_app(); if (done) break; NSLog(@"Fruit Band: the app stopped: %s", swa_last_trap_msg() ?: "?"); push((Ev){ .kind = EV_SIZE, .x = g_view.bounds.size.width, .y = g_view.bounds.size.height, .b = 1 }, nil); }
        sh_quit(); }];
    t.stackSize = 8 << 20; t.qualityOfService = NSQualityOfServiceUserInteractive; [t start];
    NSString *s = NSProcessInfo.processInfo.environment[@"SWARA_SCRIPT"]; if (s) dispatch_async(dispatch_get_global_queue(0, 0), ^{ run_script(s); });
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)a { push((Ev){ .kind = EV_QUIT }, nil); return NSTerminateLater; } // The app writes its files, then sh_quit ends it; so a log out waits and is not stopped.
- (void)application:(NSApplication *)a openURLs:(NSArray<NSURL *> *)u { for (NSURL *x in u) push((Ev){ .kind = EV_OPEN }, x.path); }
- (BOOL)applicationSupportsSecureRestorableState:(NSApplication *)a { return YES; }
@end

int main(int argc, char **argv) { if (argc > 1 && !strcmp(argv[1], "--mcp")) { swa_thread_enter(); swe_thread_enter(); return !swara_mcp(); } @autoreleasepool {
    g_panels = [NSMutableDictionary new]; g_fields = [NSMutableDictionary new]; g_controls = [NSMutableDictionary new]; g_picker = [Picker new];
    g_paint = dispatch_queue_create("paint", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0));
    [NSApplication sharedApplication]; NSApp.activationPolicy = testing() ? NSApplicationActivationPolicyAccessory : NSApplicationActivationPolicyRegular; static App *d; d = [App new]; NSApp.delegate = d; [NSApp run]; } return 0; }
