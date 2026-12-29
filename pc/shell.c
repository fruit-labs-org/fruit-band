// The Windows and Linux side of Fruit Band: window, drawing, sound, microphone, MIDI and files, with SDL3 and NanoVG.
// The app itself is Blood (../mac/src) and the sound engine too (../src). mac/shell.m is the same thing for the Mac.
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <winsock2.h>
#include <afunix.h>
#include <windows.h>
#include <mmsystem.h>
#include <shellapi.h>
#include <psapi.h>
#include <io.h>
#include <fcntl.h>
#define close_sock closesocket
#else
#define _GNU_SOURCE
#include <alsa/asoundlib.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <fcntl.h>
#include <unistd.h>
#define close_sock close
#endif
#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <SDL3/SDL_opengl.h>
#include <SDL3/SDL_opengl_glext.h>
#include <math.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include "engine.h"
#include "gl.h"
#include "nanovg.h"
#define NANOVG_GL3_IMPLEMENTATION
#define NANOVG_GL_USE_UNIFORMBUFFER 1
#include "nanovg_gl.h"
#define DR_WAV_IMPLEMENTATION
#include "dr_wav.h"
#define DR_MP3_IMPLEMENTATION
#include "dr_mp3.h"
#define DR_FLAC_IMPLEMENTATION
#include "dr_flac.h"
#include "icons.h"

#ifdef _WIN32
// The engine is a DLL there, so the app's own copy of Blood's runtime keeps its plain names.
#define swa_thread_enter blood_thread_enter
#define swa_last_trap_code blood_last_trap_code
#define swa_last_trap_msg blood_last_trap_msg
#endif
extern uint32_t swara_app(void), swara_mcp(void);
extern int32_t swa_thread_enter(void), swa_last_trap_code(void); extern const char *swa_last_trap_msg(void);
extern int32_t swe_thread_enter(void), swe_last_trap_code(void);

typedef struct { uint32_t kind, a, b, c; float x, y, z, w; } Ev;
typedef struct { uint32_t op, color; float x, y, w, h, r, p; uint32_t t0, t1; } Cmd;
typedef struct { uint32_t id, role, on, t0, t1, v0, v1; float x, y, w, h; } Acc;
enum { EV_DOWN = 1, EV_MOVE, EV_UP, EV_WHEEL = 5, EV_KEY, EV_KEYUP, EV_SIZE, EV_MENU, EV_POPUP, EV_MIDI, EV_FIELD, EV_BLUR, EV_PRESS, EV_ADJUST, EV_OPEN, EV_DIALOG, EV_MODS, EV_ENGINE, EV_QUIT, EV_THEME, EV_PINCH, EV_FIELD_END, EV_DEVICES, EV_AGENT };
#define RATE 48000
#define POOL (48000u * 60u * 60u)
#define WORDS 80000
#define BAR 34.0f
#define TIGHT -0.022f
#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define MAX(a, b) ((a) > (b) ? (a) : (b))

static bool testing(void) { static int t = -1; if (t < 0) t = getenv("SWARA_SCRIPT") != NULL; return t; }
static bool rough(void) { static int t = -1; if (t < 0) t = getenv("SWARA_ROUGH") != NULL; return t; }
static double now(void) { return SDL_GetTicksNS() * 1e-9; }
static char *str(const uint8_t *p, size_t n) { char *s = malloc(n + 1); memcpy(s, p, n); s[n] = 0; return s; }
static uint32_t give(const char *s, uint8_t *out, size_t n) { size_t k = strlen(s); if (k > n) return 0; memcpy(out, s, k); return (uint32_t)k; }
void sh_log(const uint8_t *p, size_t n) { fprintf(stderr, "Fruit Band: %.*s\n", (int)n, p); }

// ---- Events, to the app thread ----------------------------------------------------------------

#define QUEUE 1024
static Ev g_q[QUEUE]; static char *g_qt[QUEUE]; static uint32_t g_head, g_tail; static SDL_Mutex *g_mu; static SDL_Condition *g_cv; static char *g_text;
static void push(Ev e, const char *text) {
    SDL_LockMutex(g_mu);
    if (e.kind == EV_MOVE && g_head != g_tail && g_q[(g_head - 1) % QUEUE].kind == EV_MOVE) g_q[(g_head - 1) % QUEUE] = e;
    else if (g_head - g_tail < QUEUE) { g_q[g_head % QUEUE] = e; g_qt[g_head % QUEUE] = text ? SDL_strdup(text) : NULL; g_head++; }
    SDL_SignalCondition(g_cv); SDL_UnlockMutex(g_mu);
}
static double g_since, g_slow, g_rounds, g_gaps;
uint32_t sh_next(Ev *out, uint32_t ms) {
    static double was; double t = now(); if (g_since > 0 && t - g_since > g_slow) g_slow = t - g_since;
    if (ms) { if (was > 0) { g_rounds++; if (t - was > 0.03) g_gaps++; } was = t; }
    SDL_LockMutex(g_mu); if (g_head == g_tail && ms) SDL_WaitConditionTimeout(g_cv, g_mu, ms);
    uint32_t got = g_head != g_tail;
    if (got) { *out = g_q[g_tail % QUEUE]; SDL_free(g_text); g_text = g_qt[g_tail % QUEUE]; g_qt[g_tail % QUEUE] = NULL; g_tail++; }
    SDL_UnlockMutex(g_mu); g_since = now(); return got;
}
uint32_t sh_text(uint8_t *out, size_t n) { size_t k = g_text ? strlen(g_text) : 0; if (k > n) k = n; if (k) memcpy(out, g_text, k); return (uint32_t)k; }
double sh_now(void) { return now(); }

// ---- Files ------------------------------------------------------------------------------------

static const char *user_home(void) { const char *u = getenv("SWARA_USER"); if (u) return u;
#ifdef _WIN32
    u = getenv("USERPROFILE");
#else
    u = getenv("HOME");
#endif
    return u ? u : "."; }
static void make_dirs(const char *path, bool whole) { char *s = SDL_strdup(path); for (char *c = s + 1; *c; c++) if ((*c == '/' || *c == '\\') && c[-1] != ':') { char k = *c; *c = 0; SDL_CreateDirectory(s); *c = k; } if (whole) SDL_CreateDirectory(s); SDL_free(s); }
static const char *support(void) { static char d[1024]; if (*d) return d; const char *h = getenv("SWARA_HOME");
    if (h) snprintf(d, sizeof d, "%s", h);
#ifdef _WIN32
    else snprintf(d, sizeof d, "%s\\Fruit Band", getenv("APPDATA") ? getenv("APPDATA") : ".");
#else
    else if (getenv("XDG_DATA_HOME")) snprintf(d, sizeof d, "%s/fruit-band", getenv("XDG_DATA_HOME")); else snprintf(d, sizeof d, "%s/.local/share/fruit-band", user_home());
#endif
    make_dirs(d, true); return d; }
/// "~/" is the person's folder, the Mac's settings folder becomes this system's, and a bare name lives in the app's own folder.
static char *place(const uint8_t *p, size_t n) {
    char *s = str(p, n), o[2048]; const char *lib = "~/Library/Application Support/"; size_t k = strlen(lib);
    if (!strncmp(s, lib, k)) {
#ifdef _WIN32
        if (!getenv("SWARA_USER") && getenv("APPDATA")) snprintf(o, sizeof o, "%s/%s", getenv("APPDATA"), s + k); else snprintf(o, sizeof o, "%s/AppData/Roaming/%s", user_home(), s + k);
#else
        snprintf(o, sizeof o, "%s/.config/%s", user_home(), s + k);
#endif
    } else if (!strncmp(s, "~/", 2)) snprintf(o, sizeof o, "%s/%s", user_home(), s + 2);
    else if (s[0] == '/' || s[0] == '\\' || (s[0] && s[1] == ':')) snprintf(o, sizeof o, "%s", s);
    else snprintf(o, sizeof o, "%s/%s", support(), s);
    free(s); return SDL_strdup(o);
}
uint32_t sh_exists(const uint8_t *p, size_t n) { char *f = place(p, n); bool y = SDL_GetPathInfo(f, NULL); SDL_free(f); return y; }
uint32_t sh_read(const uint8_t *p, size_t n, uint8_t *out, size_t on) { char *f = place(p, n); size_t k = 0; void *d = SDL_LoadFile(f, &k); SDL_free(f); if (!d) return 0; if (k <= on) memcpy(out, d, k); SDL_free(d); return (uint32_t)k; }
static bool swap_in(const char *from, const char *to) {
#ifdef _WIN32
    wchar_t a[2048], b[2048]; MultiByteToWideChar(CP_UTF8, 0, from, -1, a, 2048); MultiByteToWideChar(CP_UTF8, 0, to, -1, b, 2048); return MoveFileExW(a, b, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
#else
    return !rename(from, to);
#endif
}
uint32_t sh_write(const uint8_t *p, size_t n, const uint8_t *data, size_t dn) {
    char *f = place(p, n), t[2100]; make_dirs(f, false); snprintf(t, sizeof t, "%s.new", f); bool good = SDL_SaveFile(t, data, dn) && swap_in(t, f); if (!good) fprintf(stderr, "Fruit Band: cannot write %s: %s\n", f, SDL_GetError()); SDL_free(f); return good;
}
uint32_t sh_date(uint8_t *out, size_t n) { time_t t = time(NULL); char s[64]; strftime(s, sizeof s, "%d %b %Y, %H:%M", localtime(&t)); return give(s, out, n); }
uint32_t sh_folder(uint8_t *out, size_t n) { char d[1200]; const char *m = getenv("SWARA_USER") ? NULL : SDL_GetUserFolder(SDL_FOLDER_MUSIC); if (m) snprintf(d, sizeof d, "%sFruit Band", m); else snprintf(d, sizeof d, "%s/Music/Fruit Band", user_home()); make_dirs(d, true); return give(d, out, n); }
static const char *program(void) { static char s[2048]; if (*s) return s;
#ifdef _WIN32
    wchar_t w[2048]; GetModuleFileNameW(NULL, w, 2048); WideCharToMultiByte(CP_UTF8, 0, w, -1, s, sizeof s, NULL, NULL);
#else
    const char *a = getenv("APPIMAGE"); if (a) snprintf(s, sizeof s, "%s", a); else { ssize_t k = readlink("/proc/self/exe", s, sizeof s - 1); if (k > 0) s[k] = 0; }
#endif
    return s; }
uint32_t sh_program(uint8_t *out, size_t n) { return give(program(), out, n); }
/// A file of the app itself, beside the program.
static char *own(const char *name) { char s[2100]; snprintf(s, sizeof s, "%sdata/%s", SDL_GetBasePath(), name); return SDL_strdup(s); }

// ---- Sound ------------------------------------------------------------------------------------

typedef struct { uint32_t op, a, b, c, d; float x, y, z; uint32_t *data; size_t n; } Msg;
#define RING 4096
static Msg g_ring[RING]; static _Atomic uint32_t g_rh, g_rt; static uint32_t *g_dead[64]; static _Atomic uint32_t g_dh, g_dt;
static swara_Engine *g_e; static float *g_pool; static const int16_t *g_pcm; static size_t g_pcm_n; static void *g_zones; static size_t g_zones_n; static _Atomic uint32_t g_filled; static _Atomic bool g_broken;
static float g_fl[32], g_fr[32]; static uint32_t g_left; static SDL_AudioStream *g_out; static uint32_t g_late; static double g_busy, g_time, g_worst;
static struct { SDL_SpinLock lock; float status[8], levels[22], loud[4]; uint32_t notes[WORDS], count; float version; double anchor_host, anchor_pos; } g_shared; static bool g_anchored;
static double g_behind = 0.02;   // seconds from making a sound to hearing it

static bool ok(void) { if (!swe_last_trap_code()) return true; if (!atomic_exchange(&g_broken, true)) push((Ev){ .kind = EV_ENGINE }, NULL); return false; }
static void take_messages(void) {
    uint32_t t = atomic_load_explicit(&g_rt, memory_order_relaxed), h = atomic_load_explicit(&g_rh, memory_order_acquire);
    for (; t != h; t++) { Msg m = g_ring[t % RING];
        if (!atomic_load(&g_broken)) { if (m.op == 100) sw_write_notes(g_e, m.data, m.n); else if (m.op == 101) sw_pieces(g_e, m.data, m.n); else if (m.op == 102) sw_curves(g_e, m.data, m.n); else { if (m.op == 6) g_anchored = false; sw_do(g_e, m.op, m.a, m.b, m.c, m.d, m.x, m.y, m.z); } ok(); }
        if (m.data) { uint32_t d = atomic_load(&g_dh); g_dead[d % 64] = m.data; atomic_store(&g_dh, d + 1); } }
    atomic_store_explicit(&g_rt, t, memory_order_release);
}
static void make_sound(float *l, float *r, uint32_t n) {
    static _Thread_local bool entered; if (!entered) { swe_thread_enter(); entered = true; }
    take_messages(); memset(l, 0, n * 4); memset(r, 0, n * 4); if (atomic_load(&g_broken)) return;
    uint32_t at = 0; while (at < n && g_left) { l[at] = g_fl[32 - g_left]; r[at] = g_fr[32 - g_left]; at++; g_left--; }
    uint32_t whole = (n - at) / 32 * 32;
    if (whole) { sw_render_bank(g_e, l + at, whole, r + at, whole, g_pool, atomic_load(&g_filled), g_pcm, g_pcm_n); if (!ok()) return; at += whole; }
    if (at < n) { sw_render_bank(g_e, g_fl, 32, g_fr, 32, g_pool, atomic_load(&g_filled), g_pcm, g_pcm_n); if (!ok()) return; g_left = 32; while (at < n) { l[at] = g_fl[32 - g_left]; r[at] = g_fr[32 - g_left]; at++; g_left--; } }
    if (SDL_TryLockSpinlock(&g_shared.lock)) {
        float st[8], lv[22]; sw_status(g_e, st, 8); sw_levels(g_e, lv, 22); memcpy(g_shared.status, st, sizeof st); sw_loudness(g_e, g_shared.loud, 4);
        for (int i = 0; i < 22; i++) g_shared.levels[i] = fmaxf(g_shared.levels[i], lv[i]);
        if (st[3] != g_shared.version) { g_shared.version = st[3]; g_shared.count = sw_read_notes(g_e, g_shared.notes, WORDS); }
        if (st[1] == 1 && !g_anchored && st[0] >= 0) { g_anchored = true; g_shared.anchor_pos = st[0]; g_shared.anchor_host = now() + g_behind + (double)(n + g_left) / RATE; }
        SDL_UnlockSpinlock(&g_shared.lock);
    }
}
static void SDLCALL on_sound(void *u, SDL_AudioStream *s, int more, int total) {
    static float l[4096], r[4096], both[8192]; uint32_t n = more / 8;
    while (n) { uint32_t k = MIN(n, 4096u); double t = now(); make_sound(l, r, k); t = now() - t; double one = (double)k / RATE; g_busy += t; g_time += one; if (t / one > g_worst) g_worst = t / one; if (t > one) g_late++;
        for (uint32_t i = 0; i < k; i++) { both[i * 2] = testing() ? 0 : l[i]; both[i * 2 + 1] = testing() ? 0 : r[i]; } SDL_PutAudioStreamData(s, both, k * 8); n -= k; }
}
static void *map_file(const char *f, size_t *n) {
#ifdef _WIN32
    wchar_t w[2048]; MultiByteToWideChar(CP_UTF8, 0, f, -1, w, 2048); HANDLE h = CreateFileW(w, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL); LARGE_INTEGER z; if (h == INVALID_HANDLE_VALUE || !GetFileSizeEx(h, &z)) return NULL;
    HANDLE m = CreateFileMappingW(h, NULL, PAGE_READONLY, 0, 0, NULL); CloseHandle(h); if (!m) return NULL; *n = (size_t)z.QuadPart; return MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0);
#else
    int fd = open(f, O_RDONLY); struct stat st; if (fd < 0 || fstat(fd, &st)) return NULL; void *m = mmap(NULL, st.st_size, PROT_READ, MAP_PRIVATE, fd, 0); close(fd); if (m == MAP_FAILED) return NULL; *n = st.st_size; return m;
#endif
}
static int SDLCALL warm(void *u) { volatile int16_t sum = 0; for (size_t i = 0; i < g_pcm_n; i += 2048) sum += g_pcm[i]; return 0; }
static void with_zones(swara_Engine *e) { if (g_zones) sw_zones(e, g_zones, g_zones_n / sizeof(swara_Zone)); }
uint32_t sh_real(uint32_t inst) { return sw_real(g_e, inst); }
static void start_engine(void) { memset(g_e, 0, sw_size()); sw_init(g_e); with_zones(g_e); g_left = 0; atomic_store(&g_broken, false); }
static void measure(void) { SDL_AudioSpec s; int n = 0; SDL_AudioDeviceID d = g_out ? SDL_GetAudioStreamDevice(g_out) : 0; if (d && SDL_GetAudioDeviceFormat(d, &s, &n) && s.freq > 0) g_behind = 2.0 * n / s.freq + 0.004; }
static void start_sound(void) {
    g_e = SDL_aligned_alloc(64, (sw_size() + 63) / 64 * 64);
#ifdef _WIN32
    // The hour of recording is only an address until it is used.
    g_pool = VirtualAlloc(NULL, (size_t)POOL * 4, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
#else
    g_pool = mmap(NULL, (size_t)POOL * 4, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE | MAP_NORESERVE, -1, 0);
#endif
    static const int16_t none[2]; char *f = own("bank.i16"); size_t n = 0; g_pcm = map_file(f, &n); g_pcm_n = n / 2; SDL_free(f); if (!g_pcm) { g_pcm = none; g_pcm_n = 2; fprintf(stderr, "Fruit Band: no recordings, every sound is calculated\n"); }
    f = own("zones.bin"); if (g_pcm != none) g_zones = SDL_LoadFile(f, &g_zones_n); SDL_free(f);
    start_engine(); SDL_DetachThread(SDL_CreateThread(warm, "warm", NULL));
    SDL_SetHint(SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES, "256"); SDL_SetHint(SDL_HINT_AUDIO_DEVICE_STREAM_ROLE, "Music");
    SDL_AudioSpec s = { SDL_AUDIO_F32, 2, RATE }; g_out = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &s, on_sound, NULL);
    if (!g_out) fprintf(stderr, "Fruit Band: no sound output: %s\n", SDL_GetError()); else { measure(); SDL_ResumeAudioStreamDevice(g_out); }
}
static void post(Msg m) { uint32_t h = atomic_load_explicit(&g_rh, memory_order_relaxed); for (int i = 0; h - atomic_load_explicit(&g_rt, memory_order_acquire) >= RING; i++) { if (i > 200) { free(m.data); return; } SDL_Delay(1); } g_ring[h % RING] = m; atomic_store_explicit(&g_rh, h + 1, memory_order_release); }
void sh_send(uint32_t op, uint32_t a, uint32_t b, uint32_t c, uint32_t d, float x, float y, float z) { post((Msg){ op, a, b, c, d, x, y, z, NULL, 0 }); }
static void send_words(uint32_t op, const uint32_t *w, size_t n) { uint32_t t = atomic_load(&g_dt); while (t != atomic_load(&g_dh)) free(g_dead[t++ % 64]); atomic_store(&g_dt, t); uint32_t *copy = malloc(n * 4 + 16); memcpy(copy, w, n * 4); post((Msg){ .op = op, .data = copy, .n = n }); }
void sh_notes(const uint32_t *w, size_t n) { send_words(100, w, n); }
void sh_clips(const uint32_t *w, size_t n) { send_words(101, w, n); }
void sh_curves(const uint32_t *w, size_t n) { send_words(102, w, n); }
uint32_t sh_read_notes(uint32_t *out, size_t n) { SDL_LockSpinlock(&g_shared.lock); uint32_t k = g_shared.count; if (k * 4 > n) k = (uint32_t)(n / 4); memcpy(out, g_shared.notes, k * 16); SDL_UnlockSpinlock(&g_shared.lock); return k; }
void sh_status(float *out, size_t n) { if (n < 34) return; SDL_LockSpinlock(&g_shared.lock); memcpy(out, g_shared.status, 32); memcpy(out + 8, g_shared.levels, 88); memset(g_shared.levels, 0, 88); memcpy(out + 30, g_shared.loud, 16); SDL_UnlockSpinlock(&g_shared.lock); }
float sh_latency(void) { return (float)g_behind; }
uint32_t sh_device(uint8_t *out, size_t n) { const char *s = g_out ? SDL_GetAudioDeviceName(SDL_GetAudioStreamDevice(g_out)) : NULL; return s ? give(s, out, n) : 0; }
void sh_engine_reset(void) { if (g_out) SDL_LockAudioStream(g_out); start_engine(); if (g_out) SDL_UnlockAudioStream(g_out); }

// ---- Microphone, sound files, saving the song as sound ----------------------------------------

static SDL_AudioStream *g_mic; static double g_mic_host; static uint32_t g_mic_first; static _Atomic uint32_t g_mic_level; static _Atomic bool g_mic_on;
static void heard(const float *v, uint32_t n) { uint32_t at = atomic_load(&g_filled); if (at + n > POOL) n = POOL - at; float top = 0; for (uint32_t i = 0; i < n; i++) { g_pool[at + i] = v[i]; top = fmaxf(top, fabsf(v[i])); } atomic_store(&g_filled, at + n); atomic_store(&g_mic_level, (uint32_t)(top * 1000)); }
static void SDLCALL on_mic(void *u, SDL_AudioStream *s, int more, int total) { static float v[4096]; int k; while ((k = SDL_GetAudioStreamData(s, v, sizeof v)) > 0) { if (!atomic_load(&g_mic_on)) continue; if (g_mic_host == 0) g_mic_host = now() - k / 4.0 / RATE - 0.01; heard(v, k / 4); } }
static int SDLCALL hum(void *u) { double k = 0; float v[480]; while (atomic_load(&g_mic_on)) { SDL_Delay(10); for (int i = 0; i < 480; i++) v[i] = 0.2f * sinf((float)fmod(k++ * 0.0288, 6.283185)); heard(v, 480); } return 0; }
uint32_t sh_mic_allowed(void) { return 2; }
void sh_mic_ask(void) { push((Ev){ .kind = EV_DIALOG, .a = 900, .b = 1 }, NULL); }
uint32_t sh_mic_start(void) {
    g_mic_first = atomic_load(&g_filled); g_mic_host = 0; atomic_store(&g_mic_on, true);
    if (rough()) { g_mic_host = now(); SDL_DetachThread(SDL_CreateThread(hum, "hum", NULL)); return 1; }
    SDL_AudioSpec s = { SDL_AUDIO_F32, 1, RATE }; g_mic = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_RECORDING, &s, on_mic, NULL);
    if (!g_mic || !SDL_ResumeAudioStreamDevice(g_mic)) { fprintf(stderr, "Fruit Band: microphone: %s\n", SDL_GetError()); atomic_store(&g_mic_on, false); return 0; } return 1;
}
void sh_mic_stop(void) { atomic_store(&g_mic_on, false); if (g_mic) SDL_DestroyAudioStream(g_mic); g_mic = NULL; }
void sh_mic_state(double *out, size_t n) { if (n < 5) return; SDL_LockSpinlock(&g_shared.lock); double pos = g_shared.anchor_pos, host = g_shared.anchor_host; SDL_UnlockSpinlock(&g_shared.lock); out[0] = g_mic_first; out[1] = atomic_load(&g_filled) - g_mic_first; out[2] = pos; out[3] = g_mic_host > 0 ? g_mic_host - host : 0; out[4] = atomic_load(&g_mic_level) / 1000.0; }
uint32_t sh_pool_used(void) { return atomic_load(&g_filled); }
void sh_pool_clear(void) { atomic_store(&g_filled, 0); }
static bool ends(const char *s, const char *e) { size_t a = strlen(s), b = strlen(e); return a >= b && !SDL_strcasecmp(s + a - b, e); }
#ifdef _WIN32
float *read_sound(const wchar_t *f, unsigned *ch, unsigned *rate, uint64_t *frames);   // win.cpp, with the decoders of Windows
#endif
/// M4A and what else the system can read, once WAV, AIFF, FLAC and MP3 have been tried.
static float *read_other(const char *f, unsigned *ch, unsigned *rate, uint64_t *frames) {
#ifdef _WIN32
    wchar_t w[2048]; MultiByteToWideChar(CP_UTF8, 0, f, -1, w, 2048); return read_sound(w, ch, rate, frames);
#else
    char t[2100]; snprintf(t, sizeof t, "%s/import.wav", support()); const char *a[] = { "ffmpeg", "-y", "-nostdin", "-loglevel", "error", "-i", f, "-vn", "-c:a", "pcm_f32le", t, NULL }; SDL_Process *p = SDL_CreateProcess(a, false); int code = 1; if (p) { SDL_WaitProcess(p, true, &code); SDL_DestroyProcess(p); }
    drwav_uint64 k = 0; float *v = code ? NULL : drwav_open_file_and_read_pcm_frames_f32(t, ch, rate, &k, NULL); *frames = k; SDL_RemovePath(t); return v;
#endif
}
uint32_t sh_import(const uint8_t *p, size_t n) {
    char *f = place(p, n); size_t z = 0; void *d = SDL_LoadFile(f, &z); float *v = NULL; unsigned ch = 0, rate = 0; uint64_t k = 0;
    if (d) { drwav_uint64 a = 0; v = drwav_open_memory_and_read_pcm_frames_f32(d, z, &ch, &rate, &a, NULL); k = a; if (!v) { drflac_uint64 b = 0; v = drflac_open_memory_and_read_pcm_frames_f32(d, z, &ch, &rate, &b, NULL); k = b; } if (!v) { drmp3_config c; drmp3_uint64 e = 0; v = drmp3_open_memory_and_read_pcm_frames_f32(d, z, &c, &e, NULL); k = e; ch = c.channels; rate = c.sampleRate; } }
    if (d && !v) v = read_other(f, &ch, &rate, &k);
    SDL_free(d); SDL_free(f); if (!v || !ch || !rate || !k) return 0;
    for (uint64_t i = 0; i < k; i++) { float m = 0; for (unsigned c = 0; c < ch; c++) m += v[i * ch + c]; v[i] = m / ch; }
    uint32_t first = atomic_load(&g_filled), at = first; SDL_AudioSpec a = { SDL_AUDIO_F32, 1, (int)rate }, b = { SDL_AUDIO_F32, 1, RATE }; SDL_AudioStream *s = SDL_CreateAudioStream(&a, &b);
    for (uint64_t i = 0; i < k; i += 65536) SDL_PutAudioStreamData(s, v + i, (int)MIN(65536u, k - i) * 4); SDL_FlushAudioStream(s);
    int got; while (at < POOL && (got = SDL_GetAudioStreamData(s, g_pool + at, (int)MIN(65536u, POOL - at) * 4)) > 0) at += got / 4;
    SDL_DestroyAudioStream(s); free(v); atomic_store(&g_filled, at); return at - first;
}
/// WAV: 24 bits, or 32 bits floating for the recordings of a song.
static bool write_wav(const char *f, float *const *ch, int cn, uint32_t frames, bool full) {
    make_dirs(f, false); SDL_IOStream *o = SDL_IOFromFile(f, "wb"); if (!o) return false; int by = full ? 4 : 3; uint32_t data = frames * cn * by; uint8_t h[44] = "RIFF\0\0\0\0WAVEfmt "; 
    #define P4(i, v) do { uint32_t q = (v); h[i] = q; h[i + 1] = q >> 8; h[i + 2] = q >> 16; h[i + 3] = q >> 24; } while (0)
    P4(4, 36 + data); P4(16, 16); h[20] = full ? 3 : 1; h[22] = cn; P4(24, RATE); P4(28, RATE * cn * by); h[32] = cn * by; h[34] = by * 8; memcpy(h + 36, "data", 4); P4(40, data);
    bool good = SDL_WriteIO(o, h, 44) == 44; uint8_t *b = malloc(65536 * 8);
    for (uint32_t at = 0; at < frames && good;) { uint32_t k = MIN(65536u, frames - at); uint8_t *w = b; for (uint32_t i = 0; i < k; i++) for (int c = 0; c < cn; c++) { float v = ch[c][at + i]; if (full) { memcpy(w, &v, 4); w += 4; } else { int32_t s = (int32_t)lrintf(fmaxf(-1, fminf(1, v)) * 8388607.0f); *w++ = s; *w++ = s >> 8; *w++ = s >> 16; } } good = SDL_WriteIO(o, b, w - b) == (size_t)(w - b); at += k; }
    free(b); return SDL_CloseIO(o) && good;
}
#ifdef _WIN32
bool write_m4a(const wchar_t *f, float *const *ch, uint32_t frames);   // win.cpp, with the encoder of Windows
#endif
static bool write_small(const char *f, float *const *ch, uint32_t frames) {
#ifdef _WIN32
    wchar_t w[2048]; MultiByteToWideChar(CP_UTF8, 0, f, -1, w, 2048); return write_m4a(w, ch, frames);
#else
    // Linux has no encoder of its own; ffmpeg is on most computers of people who make music.
    char t[2100]; snprintf(t, sizeof t, "%s.wav", f); if (!write_wav(t, ch, 2, frames, false)) return false;
    const char *a[] = { "ffmpeg", "-y", "-loglevel", "error", "-i", t, "-c:a", "aac", "-b:a", "256k", f, NULL }; SDL_Process *p = SDL_CreateProcess(a, false); int code = 1; if (p) { SDL_WaitProcess(p, true, &code); SDL_DestroyProcess(p); } SDL_RemovePath(t); return !code;
#endif
}
uint32_t sh_pool_save(const uint8_t *p, size_t n) { char *f = place(p, n); bool g = write_wav(f, (float *[]){ g_pool }, 1, atomic_load(&g_filled), true); SDL_free(f); return g; }
static _Atomic uint32_t g_keeping, g_newest; typedef struct { char *f; uint32_t me, frames; } Keep;
static int SDLCALL keep(void *u) { Keep *k = u; static SDL_SpinLock one; SDL_LockSpinlock(&one); char t[2100]; snprintf(t, sizeof t, "%s.new", k->f); if (k->me == atomic_load(&g_newest) && write_wav(t, (float *[]){ g_pool }, 1, k->frames, true)) swap_in(t, k->f); SDL_UnlockSpinlock(&one); SDL_free(k->f); free(k); atomic_fetch_sub(&g_keeping, 1); return 0; }
void sh_pool_keep(const uint8_t *p, size_t n) { Keep *k = malloc(sizeof *k); *k = (Keep){ place(p, n), atomic_fetch_add(&g_newest, 1) + 1, atomic_load(&g_filled) }; atomic_fetch_add(&g_keeping, 1); SDL_DetachThread(SDL_CreateThread(keep, "keep", k)); }

static swara_Engine *g_b; static float *g_bl, *g_br; static uint32_t g_bn, g_bcap;
static void bounce_drop(void) { if (g_b) SDL_aligned_free(g_b); free(g_bl); free(g_br); g_b = NULL; g_bl = g_br = NULL; }
void sh_bounce_open(uint32_t frames) { bounce_drop(); g_b = SDL_aligned_alloc(64, (sw_size() + 63) / 64 * 64); memset(g_b, 0, sw_size()); sw_init(g_b); with_zones(g_b); g_bcap = (frames + 31) / 32 * 32; g_bl = calloc(g_bcap, 4); g_br = calloc(g_bcap, 4); g_bn = 0; }
void sh_bounce_do(uint32_t op, uint32_t a, uint32_t b, uint32_t c, uint32_t d, float x, float y, float z) { sw_do(g_b, op, a, b, c, d, x, y, z); }
void sh_bounce_words(uint32_t clips, const uint32_t *w, size_t n) { if (clips == 2) sw_curves(g_b, w, n); else if (clips) sw_pieces(g_b, w, n); else sw_write_notes(g_b, w, n); }
float sh_bounce_run(uint32_t frames) { uint32_t k = MIN(frames / 32 * 32, g_bcap - g_bn); if (k) sw_render_bank(g_b, g_bl + g_bn, k, g_br + g_bn, k, g_pool, atomic_load(&g_filled), g_pcm, g_pcm_n); g_bn += k; return g_bcap ? (float)g_bn / g_bcap : 1; }
uint32_t sh_bounce_save(const uint8_t *p, size_t n, uint32_t least, uint32_t fade) {
    uint32_t end = g_bn, good = 0; while (end > least && fabsf(g_bl[end - 1]) + fabsf(g_br[end - 1]) < 0.0003f) end--;
    for (uint32_t i = 0; i < 4800 && i < end; i++) { float g = i / 4800.0f; if (end < g_bn || end > least) { g_bl[end - 1 - i] *= g; g_br[end - 1 - i] *= g; } }
    for (uint32_t i = 0; i < fade && i < end; i++) { float g = (float)i / fade; g_bl[end - 1 - i] *= g; g_br[end - 1 - i] *= g; }
    if (n) { char *f = place(p, n); make_dirs(f, false); good = ends(f, ".m4a") ? write_small(f, (float *[]){ g_bl, g_br }, end) : write_wav(f, (float *[]){ g_bl, g_br }, 2, end, false); SDL_free(f); }
    bounce_drop(); return good;
}

// ---- MIDI keyboards ---------------------------------------------------------------------------

static _Atomic uint32_t g_midi_count;
uint32_t sh_midi_count(void) { return atomic_load(&g_midi_count); }
#ifdef _WIN32
static void CALLBACK on_midi(HMIDIIN h, UINT m, DWORD_PTR u, DWORD_PTR v, DWORD_PTR t) { if (m == MIM_DATA && (v & 0xff) < 0xf0) push((Ev){ .kind = EV_MIDI, .a = v >> 4 & 15, .b = v >> 8 & 127, .c = v >> 16 & 127 }, NULL); }
static int SDLCALL midi(void *u) { HMIDIIN h[16]; UINT open = 0; for (;;) { UINT n = MIN(midiInGetNumDevs(), 16u); if (n != open) { for (UINT i = 0; i < open; i++) if (h[i]) { midiInReset(h[i]); midiInClose(h[i]); } for (UINT i = 0; i < n; i++) { h[i] = NULL; if (!midiInOpen(&h[i], i, (DWORD_PTR)on_midi, 0, CALLBACK_FUNCTION)) midiInStart(h[i]); } open = n; atomic_store(&g_midi_count, n); push((Ev){ .kind = EV_DEVICES }, NULL); } SDL_Delay(1500); } }
#else
static int SDLCALL midi(void *u) {
    snd_seq_t *q; if (snd_seq_open(&q, "default", SND_SEQ_OPEN_INPUT, 0)) return 0; snd_seq_set_client_name(q, "Fruit Band"); int me = snd_seq_client_id(q), port = snd_seq_create_simple_port(q, "in", SND_SEQ_PORT_CAP_WRITE | SND_SEQ_PORT_CAP_SUBS_WRITE, SND_SEQ_PORT_TYPE_APPLICATION); snd_seq_nonblock(q, 1); uint32_t was = 0;
    for (int turn = 0;; turn++) {
        if (turn % 300 == 0) { uint32_t n = 0; snd_seq_client_info_t *c; snd_seq_port_info_t *p; snd_seq_client_info_alloca(&c); snd_seq_port_info_alloca(&p); snd_seq_client_info_set_client(c, -1);
            while (!snd_seq_query_next_client(q, c)) { int id = snd_seq_client_info_get_client(c); if (id == me || id == 0) continue; snd_seq_port_info_set_client(p, id); snd_seq_port_info_set_port(p, -1); while (!snd_seq_query_next_port(q, p)) { unsigned k = snd_seq_port_info_get_capability(p); if ((k & (SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_SUBS_READ)) != (SND_SEQ_PORT_CAP_READ | SND_SEQ_PORT_CAP_SUBS_READ) || !(snd_seq_port_info_get_type(p) & SND_SEQ_PORT_TYPE_MIDI_GENERIC) || id == 14) continue; snd_seq_connect_from(q, port, id, snd_seq_port_info_get_port(p)); n++; } }
            if (n != was) { was = n; atomic_store(&g_midi_count, n); push((Ev){ .kind = EV_DEVICES }, NULL); } }
        snd_seq_event_t *e; while (snd_seq_event_input(q, &e) >= 0) { if (e->type == SND_SEQ_EVENT_NOTEON) push((Ev){ .kind = EV_MIDI, .a = 9, .b = e->data.note.note, .c = e->data.note.velocity }, NULL); else if (e->type == SND_SEQ_EVENT_NOTEOFF) push((Ev){ .kind = EV_MIDI, .a = 8, .b = e->data.note.note }, NULL); else if (e->type == SND_SEQ_EVENT_CONTROLLER) push((Ev){ .kind = EV_MIDI, .a = 11, .b = e->data.control.param, .c = e->data.control.value }, NULL); else if (e->type == SND_SEQ_EVENT_PITCHBEND) { int v = e->data.control.value + 8192; push((Ev){ .kind = EV_MIDI, .a = 14, .b = v & 127, .c = v >> 7 & 127 }, NULL); } }
        SDL_Delay(5);
    }
}
#endif

// ---- Drawing ----------------------------------------------------------------------------------

typedef struct { uint32_t id, seen; float x, y, w, h; Cmd *cmds; size_t n; uint8_t *text; size_t tn; } Panel;
static Panel g_p[256]; static int g_pn; static uint32_t g_frame; static SDL_Mutex *g_pm; static _Atomic uint32_t g_dirty = 1;
static SDL_Window *g_win; static NVGcontext *vg; static float g_scale = 1, g_w, g_h; static bool g_dark; static int g_font[4], g_icon, g_art[128], g_arts, g_logo; static float g_em[2] = { 1.21f, 1 };
typedef struct { char text[4096]; int caret; } Edit;
static struct Field { uint32_t id, seen; float x, y, w, h; char hint[128]; Edit e; } g_fields[4]; static int g_fn, g_focus = -1;
typedef struct { int id, state; char title[96], keys[40]; } Item; typedef struct { char title[40]; Item it[40]; int n; float x, w; } Menu; static Menu g_menu[12]; static int g_mn;
static struct { bool on; int kind; uint32_t tag; float x, y, w, h, scroll; Item it[64]; int n, hot, menu; } g_pop;    // kind 0 popup, 1 menu of the bar, 2 what to open
static struct { bool on, input; uint32_t tag; char title[256], body[512], button[3][48]; int n; Edit e; float bx[3], by, bw[3]; } g_ask; static float g_mx, g_my;
static void dirty(void) { atomic_store(&g_dirty, 1); SDL_Event e = { .type = SDL_EVENT_USER }; SDL_PushEvent(&e); }

void sh_begin(void) { g_frame++; }
void sh_panel(uint32_t id, float x, float y, float w, float h, const Cmd *cmds, size_t n, const uint8_t *text, size_t tn) {
    SDL_LockMutex(g_pm); int i = 0; while (i < g_pn && g_p[i].id < id) i++;
    if (i == g_pn || g_p[i].id != id) { if (g_pn == 256) { SDL_UnlockMutex(g_pm); return; } memmove(g_p + i + 1, g_p + i, (g_pn - i) * sizeof(Panel)); g_pn++; g_p[i] = (Panel){ .id = id }; }
    Panel *p = &g_p[i]; p->seen = g_frame; bool same = p->x == x && p->y == y && p->w == w && p->h == h && p->n == n && p->tn == tn && p->cmds && !memcmp(p->cmds, cmds, n * sizeof(Cmd)) && !memcmp(p->text, text, tn);
    if (!same) { p->x = x; p->y = y; p->w = w; p->h = h; p->cmds = realloc(p->cmds, n * sizeof(Cmd) + 1); memcpy(p->cmds, cmds, n * sizeof(Cmd)); p->text = realloc(p->text, tn + 1); memcpy(p->text, text, tn); p->n = n; p->tn = tn; atomic_store(&g_dirty, 1); }
    SDL_UnlockMutex(g_pm);
}
void sh_field(uint32_t id, float x, float y, float w, float h, const uint8_t *hint, size_t n) {
    SDL_LockMutex(g_pm); int i = 0; while (i < g_fn && g_fields[i].id != id) i++; if (i == g_fn) { if (g_fn == 4) { SDL_UnlockMutex(g_pm); return; } g_fn++; g_fields[i].id = id; }
    struct Field *f = &g_fields[i]; f->seen = g_frame; f->x = x; f->y = y; f->w = w; f->h = h; snprintf(f->hint, sizeof f->hint, "%.*s", (int)n, hint); SDL_UnlockMutex(g_pm);
}
void sh_commit(const Acc *acc, size_t n, const uint8_t *text, size_t tn) {
    SDL_LockMutex(g_pm); for (int i = 0; i < g_pn;) if (g_p[i].seen != g_frame) { free(g_p[i].cmds); free(g_p[i].text); memmove(g_p + i, g_p + i + 1, (g_pn - i - 1) * sizeof(Panel)); g_pn--; atomic_store(&g_dirty, 1); } else i++;
    SDL_UnlockMutex(g_pm); if (atomic_load(&g_dirty)) dirty();
}
static NVGcolor rgba(uint32_t c) { return nvgRGBA(c >> 24, c >> 16 & 255, c >> 8 & 255, c & 255); }
/// Texts speak of the Mac; here they name this system's keys and places. `room` is the size of `s`.
static void ctrl(char *s, size_t room) {
    static const char *const say[][2] = { { "Command", "Ctrl" }, { "System Settings, Privacy & Security, Microphone",
#ifdef _WIN32
        "Settings, Privacy & security, Microphone"
#else
        "the settings of your system"
#endif
        }, { "Your Mac\xe2\x80\x99s", "Your computer\xe2\x80\x99s" }, { "Your Mac", "Your computer" }, { "your Mac", "your computer" }, { "this Mac", "this computer" }, { "the Mac", "the computer" }, { "Finder", "folder" }, { "Option", "Alt" } };
    for (size_t i = 0; i < sizeof say / sizeof *say; i++) { size_t a = strlen(say[i][0]), b = strlen(say[i][1]); for (char *c = s; (c = strstr(c, say[i][0])); c += b) { if (strlen(s) + b >= room + a) return; memmove(c + b, c + a, strlen(c + a) + 1); memcpy(c, say[i][1], b); } }
}
static float text_in(float x, float y, float w, float h, const char *s, float size, int style, uint32_t color) {
    static const int weight[4] = { 0, 1, 2, 3 }; nvgFontFaceId(vg, g_font[weight[style & 3]]); nvgFontSize(vg, size * g_em[0]); nvgFillColor(vg, rgba(color)); int al = style >> 3;
    if (style & 4) { // numbers that do not dance: every figure is as wide as a nought
        float nought = nvgTextBounds(vg, 0, 0, "0", NULL, NULL), full = 0; for (const char *c = s; *c; c++) { char b[2] = { *c }; full += *c >= '0' && *c <= '9' ? nought : nvgTextBounds(vg, 0, 0, b, NULL, NULL); }
        if ((unsigned char)*s < 128) { float at = al == 1 ? x + (w - full) / 2 : al == 2 ? x + w - full : x; nvgTextAlign(vg, NVG_ALIGN_LEFT | NVG_ALIGN_MIDDLE); for (const char *c = s; *c; c++) { char b[2] = { *c }; bool d = *c >= '0' && *c <= '9'; float a = nvgTextBounds(vg, 0, 0, b, NULL, NULL); nvgText(vg, at + (d ? (nought - a) / 2 : 0), y + h / 2, b, NULL); at += d ? nought : a; } return full; }
    }
    char cut[4100]; float full = nvgTextBounds(vg, 0, 0, s, NULL, NULL);
    if (w > 0 && full > w + 0.5f) { size_t k = strlen(s); float dots = nvgTextBounds(vg, 0, 0, "…", NULL, NULL); snprintf(cut, sizeof cut - 4, "%s", s); k = MIN(k, sizeof cut - 5); while (k > 0) { k--; while (k > 0 && ((unsigned char)cut[k] & 0xC0) == 0x80) k--; cut[k] = 0; if (nvgTextBounds(vg, 0, 0, cut, NULL, NULL) + dots <= w) break; } while (k > 0 && cut[k - 1] == ' ') cut[--k] = 0; strcat(cut, "…"); s = cut; full = nvgTextBounds(vg, 0, 0, s, NULL, NULL); }
    nvgTextAlign(vg, NVG_ALIGN_LEFT | NVG_ALIGN_MIDDLE); nvgText(vg, al == 1 ? x + (w - full) / 2 : al == 2 ? x + w - full : x, y + h / 2, s, NULL); return full;
}
/// Inter is a little wider than the Mac's letters: it is set tighter, and a text that nearly fits is made slightly smaller before it is cut.
static float text_at(float x, float y, float w, float h, const char *s, float size, int style, uint32_t color) {
    nvgFontFaceId(vg, g_font[style & 3]); nvgFontSize(vg, size * g_em[0]); nvgTextLetterSpacing(vg, size * TIGHT);
    if (w > 0) { float full = nvgTextBounds(vg, 0, 0, s, NULL, NULL); if (full > w && full < w * 1.18f) { size *= w / full * 0.995f; nvgTextLetterSpacing(vg, size * TIGHT); } }
    float k = text_in(x, y, w, h, s, size, style, color); nvgTextLetterSpacing(vg, 0); return k;
}
static void icon_at(float x, float y, float w, float h, const char *name, float size, uint32_t color) {
    for (size_t i = 0; i < sizeof ICONS / sizeof *ICONS; i++) if (!strcmp(ICONS[i].name, name)) { nvgFontFaceId(vg, g_icon); nvgFontSize(vg, size * 1.22f * g_em[1]); nvgFillColor(vg, rgba(color)); nvgTextAlign(vg, NVG_ALIGN_LEFT | NVG_ALIGN_BASELINE);
        float b[4]; nvgTextBounds(vg, 0, 0, ICONS[i].glyph, NULL, b); float s = size * 1.22f; nvgText(vg, x + (w - s) / 2, y + (h + s) / 2 - s * ICON_DOWN, ICONS[i].glyph, NULL); return; }
    fprintf(stderr, "Fruit Band: no symbol %s\n", name);
}
static void box(float x, float y, float w, float h, float r) { nvgBeginPath(vg); r = MIN(r, MIN(w, h) / 2); if (r <= 0) nvgRect(vg, x, y, w, h); else nvgRoundedRect(vg, x, y, w, h, r); }
static void shade(float x, float y, float w, float h, float r, float blur, uint32_t c) { NVGpaint p = nvgBoxGradient(vg, x, y + blur / 3, w, h, MIN(r, MIN(w, h) / 2) + blur * 0.35f, blur * 1.5f, rgba(c), rgba(c & 0xFFFFFF00)); nvgBeginPath(vg); nvgRect(vg, x - blur * 2, y - blur * 2, w + blur * 4, h + blur * 4.5f); nvgFillPaint(vg, p); nvgFill(vg); }
static void draw_panel(const Panel *p) {
    float ox = p->x, oy = p->y + BAR; char s[4096]; struct { float c[5]; } card[16]; int depth = 0;
    nvgSave(vg); nvgScissor(vg, ox, oy, p->w, p->h); memset(nvg_card, 0, sizeof nvg_card);
    for (size_t i = 0; i < p->n; i++) { const Cmd *c = &p->cmds[i]; float x = c->x + ox, y = c->y + oy; NVGcolor col = rgba(c->color);
        if (c->op == 4 || c->op == 5) { size_t k = MIN((size_t)(c->t1 - c->t0), sizeof s - 1); memcpy(s, p->text + c->t0, k); s[k] = 0; }
        switch (c->op) {
        case 1: box(x, y, c->w, c->h, c->r); nvgFillColor(vg, col); nvgFill(vg); break;
        case 2: box(x + c->p / 2, y + c->p / 2, c->w - c->p, c->h - c->p, c->r - c->p / 2); nvgStrokeColor(vg, col); nvgStrokeWidth(vg, c->p); nvgStroke(vg); break;
        case 3: box(x, y, c->w, c->h, c->r); nvgFillPaint(vg, nvgLinearGradient(vg, x, y, c->p > 0 ? x + c->w : x, c->p > 0 ? y : y + c->h, col, rgba(c->t0))); nvgFill(vg); break;
        case 4: if (*s) { ctrl(s, sizeof s); text_at(x, y, c->w, c->h, s, c->p, (int)c->r, c->color); } break;
        case 5: icon_at(x, y, c->w, c->h, s, c->p, c->color); break;
        case 6: if ((int)c->t0 < g_arts) { nvgBeginPath(vg); nvgRect(vg, x, y, c->w, c->h); nvgFillPaint(vg, nvgImagePattern(vg, x, y, c->w, c->h, 0, g_art[c->t0], (c->color & 255) / 255.0f)); nvgFill(vg); } break;
        case 7: nvgBeginPath(vg); nvgMoveTo(vg, x, y); nvgLineTo(vg, c->w + ox, c->h + oy); nvgLineCap(vg, c->r > 0 ? NVG_ROUND : NVG_BUTT); nvgStrokeColor(vg, col); nvgStrokeWidth(vg, c->p); nvgStroke(vg); break;
        case 8: nvgSave(vg); if (depth < 16) memcpy(card[depth].c, nvg_card, sizeof nvg_card); depth++; nvgIntersectScissor(vg, x, y, c->w, c->h); if (c->r > 0 && nvg_card[4] == 0) { nvg_card[0] = x + c->w / 2; nvg_card[1] = y + c->h / 2; nvg_card[2] = c->w / 2; nvg_card[3] = c->h / 2; nvg_card[4] = MIN(c->r, MIN(c->w, c->h) / 2); } break;
        case 9: if (depth > 0) { depth--; if (depth < 16) memcpy(nvg_card, card[depth].c, sizeof nvg_card); nvgRestore(vg); } break;
        case 10: { uint32_t used = atomic_load(&g_filled); double per = c->w > 0 ? c->t1 / c->w : 0; float mid = y + c->h / 2; nvgBeginPath(vg);
            for (float at = MAX(0, floorf(ox - x)); at < c->w && x + at < ox + p->w; at += 1) { uint32_t a = c->t0 + (uint32_t)(at * per), b = c->t0 + (uint32_t)((at + 1) * per), step = MAX(1u, (b - a) / 48); float top = 0; for (uint32_t k = a; k <= b && k < used; k += step) top = fmaxf(top, fabsf(g_pool[k])); float h = fmaxf(1, fminf(1, top * c->p) * c->h); nvgRect(vg, x + at, mid - h / 2, 0.9f, h); }
            nvgShapeAntiAlias(vg, 0); nvgFillColor(vg, col); nvgFill(vg); nvgShapeAntiAlias(vg, 1); break; }
        case 11: shade(x, y, c->w, c->h, c->r, c->p, c->color); break;
        case 12: nvgBeginPath(vg); nvgArc(vg, x, y, c->w, c->h, c->r, NVG_CW); nvgLineCap(vg, NVG_ROUND); nvgStrokeColor(vg, col); nvgStrokeWidth(vg, c->p); nvgStroke(vg); break;
        case 13: nvgBeginPath(vg); nvgMoveTo(vg, x, y); nvgLineTo(vg, c->w + ox, c->h + oy); nvgLineTo(vg, c->r + ox, c->p + oy); nvgClosePath(vg); nvgFillColor(vg, col); nvgFill(vg); break;
        } }
    while (depth-- > 0) nvgRestore(vg); memset(nvg_card, 0, sizeof nvg_card); nvgRestore(vg);
}
#define INK (g_dark ? 0xF2F2F5FFu : 0x1C1C1EFFu)
#define SOFT (g_dark ? 0xA5A5AEFFu : 0x6B6B73FFu)
#define SHEET (g_dark ? 0x2A2A2EFFu : 0xFFFFFFFFu)
#define ACCENT 0x0A66FFFFu
static void draw_edit(Edit *e, float x, float y, float w, float h, const char *hint, bool on) {
    nvgSave(vg); nvgIntersectScissor(vg, x, y, w, h); if (!*e->text) text_at(x, y, w, h, hint, 14, 0, SOFT); 
    char head[4096]; memcpy(head, e->text, e->caret); head[e->caret] = 0; nvgFontFaceId(vg, g_font[0]); nvgFontSize(vg, 14 * g_em[0]); nvgTextLetterSpacing(vg, 14 * TIGHT); float at = nvgTextBounds(vg, 0, 0, head, NULL, NULL), off = fmaxf(0, at - w + 4); nvgTextLetterSpacing(vg, 0);
    if (*e->text) text_at(x - off, y, 0, h, e->text, 14, 0, INK);
    if (on) { box(x + at - off, y + h / 2 - 9, 1.5f, 18, 0); nvgFillColor(vg, rgba(ACCENT)); nvgFill(vg); } nvgRestore(vg);
}
static void draw_items(void) {
    shade(g_pop.x, g_pop.y, g_pop.w, g_pop.h, 12, 18, 0x00000060); box(g_pop.x, g_pop.y, g_pop.w, g_pop.h, 12); nvgFillColor(vg, rgba(SHEET)); nvgFill(vg); nvgStrokeColor(vg, rgba(g_dark ? 0xFFFFFF22 : 0x00000018)); nvgStrokeWidth(vg, 1); nvgStroke(vg);
    nvgSave(vg); nvgIntersectScissor(vg, g_pop.x, g_pop.y + 4, g_pop.w, g_pop.h - 8); float y = g_pop.y + 6 - g_pop.scroll; g_pop.hot = -1;
    for (int i = 0; i < g_pop.n; i++) { Item *t = &g_pop.it[i]; float h = t->id == -1 ? 11 : 30;
        if (t->id == -1) { box(g_pop.x + 12, y + 5, g_pop.w - 24, 1, 0); nvgFillColor(vg, rgba(g_dark ? 0xFFFFFF22 : 0x00000018)); nvgFill(vg); }
        else { bool off = g_pop.kind == 1 && t->state == 2, hot = !off && g_mx >= g_pop.x && g_mx < g_pop.x + g_pop.w && g_my >= y && g_my < y + h; if (hot) { g_pop.hot = i; box(g_pop.x + 5, y, g_pop.w - 10, h, 8); nvgFillColor(vg, rgba(ACCENT)); nvgFill(vg); }
            uint32_t ink = hot ? 0xFFFFFFFF : off ? (INK & 0xFFFFFF00) | 0x60 : INK; if (t->state == 1) icon_at(g_pop.x + 8, y, 20, h, "checkmark", 12, ink); text_at(g_pop.x + 32, y, g_pop.w - 44, h, t->title, 14, 0, ink);
            if (*t->keys) text_at(g_pop.x, y, g_pop.w - 14, h, t->keys, 13, 16, hot ? 0xFFFFFFCC : SOFT); } y += h; }
    nvgRestore(vg);
}
static void draw_ask(void) {
    float w = 440, h = 132 + (*g_ask.body ? 44 : 0) + (g_ask.input ? 50 : 0), x = (g_w - w) / 2, y = (g_h - h) / 2; box(0, 0, g_w, g_h, 0); nvgFillColor(vg, rgba(0x00000060)); nvgFill(vg);
    shade(x, y, w, h, 20, 24, 0x00000060); box(x, y, w, h, 20); nvgFillColor(vg, rgba(SHEET)); nvgFill(vg); text_at(x + 26, y + 20, w - 52, 26, g_ask.title, 18, 3, INK); float at = y + 54;
    if (*g_ask.body) { nvgFontFaceId(vg, g_font[0]); nvgFontSize(vg, 14 * g_em[0]); nvgFillColor(vg, rgba(SOFT)); nvgTextAlign(vg, NVG_ALIGN_LEFT | NVG_ALIGN_TOP); nvgTextBox(vg, x + 26, at, w - 52, g_ask.body, NULL); at += 44; }
    if (g_ask.input) { box(x + 26, at, w - 52, 38, 10); nvgFillColor(vg, rgba(g_dark ? 0x1C1C1FFF : 0xF2F2F5FF)); nvgFill(vg); nvgStrokeColor(vg, rgba(ACCENT)); nvgStrokeWidth(vg, 1.5f); nvgStroke(vg); draw_edit(&g_ask.e, x + 38, at, w - 76, 38, "", true); at += 50; }
    float bx = x + w - 26; g_ask.by = y + h - 56; for (int i = 0; i < g_ask.n; i++) { nvgFontFaceId(vg, g_font[2]); nvgFontSize(vg, 14 * g_em[0]); float k = nvgTextBounds(vg, 0, 0, g_ask.button[i], NULL, NULL) + 36; bx -= k; g_ask.bx[i] = bx; g_ask.bw[i] = k; bool hot = g_mx >= bx && g_mx < bx + k && g_my >= g_ask.by && g_my < g_ask.by + 36;
        box(bx, g_ask.by, k, 36, 18); nvgFillColor(vg, rgba(i == 0 ? (hot ? 0x2F7DFFFF : ACCENT) : g_dark ? (hot ? 0x55555CFF : 0x444449FF) : (hot ? 0xDCDCE0FF : 0xEBEBEFFF))); nvgFill(vg); text_at(bx, g_ask.by, k, 36, g_ask.button[i], 14, 2 + 8, i == 0 ? 0xFFFFFFFF : INK); bx -= 10; }
}
static void draw(void) {
    int pw, ph; SDL_GetWindowSizeInPixels(g_win, &pw, &ph); atomic_store(&g_dirty, 0);
    glViewport(0, 0, pw, ph); NVGcolor g = rgba(g_dark ? 0x0B0B0CFF : 0xF2F2F5FF); glClearColor(g.r, g.g, g.b, 1); glClear(GL_COLOR_BUFFER_BIT | GL_STENCIL_BUFFER_BIT); nvgBeginFrame(vg, g_w, g_h, g_scale);
    SDL_LockMutex(g_pm);
    bool field = false; for (int i = 0; i < g_pn; i++) {
        if (!field && g_p[i].id >= 500) { field = true; goto fields; } back: draw_panel(&g_p[i]); continue;
        fields: for (int k = 0; k < g_fn; k++) if (g_fields[k].seen + 1 >= g_frame && !g_ask.on) { struct Field *f = &g_fields[k]; float x = f->x, y = f->y + BAR; bool on = k == g_focus; box(x, y, f->w, f->h, f->h / 2); nvgFillColor(vg, rgba(SHEET)); nvgFill(vg); nvgStrokeColor(vg, rgba(on ? ACCENT : g_dark ? 0xFFFFFF2E : 0x00000028)); nvgStrokeWidth(vg, on ? 2 : 1); nvgStroke(vg); icon_at(x + 8, y, 20, f->h, "magnifyingglass", 13, SOFT); draw_edit(&f->e, x + 34, y, f->w - 62, f->h, f->hint, on); if (*f->e.text) icon_at(x + f->w - 28, y, 20, f->h, "xmark", 12, SOFT); } if (i < g_pn) goto back;
    }
    if (!field) for (int k = 0; k < g_fn; k++) if (g_fields[k].seen + 1 >= g_frame) { struct Field *f = &g_fields[k]; float x = f->x, y = f->y + BAR; bool on = k == g_focus; box(x, y, f->w, f->h, f->h / 2); nvgFillColor(vg, rgba(SHEET)); nvgFill(vg); nvgStrokeColor(vg, rgba(on ? ACCENT : g_dark ? 0xFFFFFF2E : 0x00000028)); nvgStrokeWidth(vg, on ? 2 : 1); nvgStroke(vg); icon_at(x + 8, y, 20, f->h, "magnifyingglass", 13, SOFT); draw_edit(&f->e, x + 34, y, f->w - 62, f->h, f->hint, on); if (*f->e.text) icon_at(x + f->w - 28, y, 20, f->h, "xmark", 12, SOFT); }
    SDL_UnlockMutex(g_pm);
    // The menu bar, and the logo where a Mac has its window buttons.
    box(0, 0, g_w, BAR, 0); nvgFillColor(vg, rgba(g_dark ? 0x1C1C1EFF : 0xFFFFFFFF)); nvgFill(vg); float x = 8;
    for (int i = 0; i < g_mn; i++) { nvgFontFaceId(vg, g_font[1]); nvgFontSize(vg, 13.5f * g_em[0]); float w = nvgTextBounds(vg, 0, 0, g_menu[i].title, NULL, NULL) + 22; g_menu[i].x = x; g_menu[i].w = w; bool hot = g_pop.on && g_pop.kind == 1 ? g_pop.menu == i : g_my < BAR && g_mx >= x && g_mx < x + w; if (hot) { box(x, 4, w, BAR - 8, 8); nvgFillColor(vg, rgba(g_dark ? 0xFFFFFF1E : 0x00000012)); nvgFill(vg); } text_at(x, 0, w, BAR, g_menu[i].title, 13.5f, 1 + 8, INK); x += w; }
    if (g_logo) { nvgBeginPath(vg); nvgRect(vg, 26, BAR + 14, 38, 38); nvgFillPaint(vg, nvgImagePattern(vg, 26, BAR + 14, 38, 38, 0, g_logo, 1)); nvgFill(vg); }
    if (g_pop.on) draw_items(); if (g_ask.on) draw_ask();
    nvgEndFrame(vg);
}

// ---- Menus, dialogs, settings -----------------------------------------------------------------

typedef struct { int kind; uint32_t tag; float x, y; char *a, *b, *c, *d; } Job;   // what the app thread wants the window to do
static void later(Job j) { Job *k = malloc(sizeof j); *k = j; SDL_Event e = { .type = SDL_EVENT_USER, .user = { .type = SDL_EVENT_USER, .code = 1, .data1 = k } }; SDL_PushEvent(&e); }
static int lines(char *s, char **out, int most) { int n = 0; for (char *c = s; c && n < most;) { out[n++] = c; c = strchr(c, '\n'); if (c) *c++ = 0; } return n; }
void sh_menus(const uint8_t *p, size_t n) { later((Job){ .kind = 1, .a = str(p, n) }); }
void sh_popup(uint32_t tag, float x, float y, const uint8_t *p, size_t n) {
    if (rough()) { uint32_t k = 1; for (size_t i = 0; i < n; i++) k += p[i] == '\n'; push((Ev){ .kind = EV_POPUP, .a = tag, .b = SDL_rand(k) }, NULL); return; } later((Job){ .kind = 2, .tag = tag, .x = x, .y = y + BAR, .a = str(p, n) }); }
void sh_ask(uint32_t tag, const uint8_t *t, size_t tn, const uint8_t *b, size_t bn, const uint8_t *k, size_t kn, const uint8_t *i, size_t in) {
    if (rough()) { uint32_t c = 1; for (size_t q = 0; q < kn; q++) c += k[q] == '|'; char *s = str(i, in); push((Ev){ .kind = EV_DIALOG, .a = tag, .b = 1 + SDL_rand(c) }, s); free(s); return; } later((Job){ .kind = 3, .tag = tag, .a = str(t, tn), .b = str(b, bn), .c = str(k, kn), .d = str(i, in) }); }
void sh_open_dialog(uint32_t tag, const uint8_t *p, size_t n) { if (rough()) { char f[1200]; snprintf(f, sizeof f, "%s/rough.%s", support(), n > 5 && !memcmp(p, "audio", 5) ? "wav" : n >= 5 && !memcmp(p, "audio", 5) ? "wav" : "fruitband"); bool y = SDL_GetPathInfo(f, NULL); push((Ev){ .kind = EV_DIALOG, .a = tag, .b = y }, y ? f : ""); return; } later((Job){ .kind = 4, .tag = tag, .a = str(p, n) }); }
void sh_save_dialog(uint32_t tag, const uint8_t *m, size_t mn, const uint8_t *p, size_t n) { if (rough()) { char *k = str(p, n), f[1200], *c = strchr(k, ','); if (c) *c = 0; snprintf(f, sizeof f, "%s/rough.%s", support(), k); free(k); push((Ev){ .kind = EV_DIALOG, .a = tag, .b = 1 }, f); return; } later((Job){ .kind = 5, .tag = tag, .a = str(m, mn), .b = str(p, n) }); }
void sh_field_clear(uint32_t id) { later((Job){ .kind = 6, .tag = id }); }
void sh_field_focus(uint32_t id) { later((Job){ .kind = 7, .tag = id }); }
void sh_title(const uint8_t *p, size_t n, const uint8_t *path, size_t pn, uint32_t edited) { char s[300]; snprintf(s, sizeof s, "%s%.*s – Fruit Band", edited ? "• " : "", (int)MIN(n, 200), p); later((Job){ .kind = 8, .a = str((uint8_t *)s, strlen(s)) }); }
void sh_cursor(uint32_t k) { static uint32_t was; if (k != was) { was = k; later((Job){ .kind = 9, .tag = k }); } }
void sh_drag_window(uint32_t clicks) {}
static int g_theme;
uint32_t sh_theme(uint32_t want) { g_theme = want; g_dark = want == 2 || (want == 0 && SDL_GetSystemTheme() == SDL_SYSTEM_THEME_DARK); dirty(); return g_dark; }
void sh_copy(const uint8_t *p, size_t n) { if (!testing()) later((Job){ .kind = 10, .a = str(p, n) }); }
void sh_open_url(const uint8_t *p, size_t n) { if (testing()) return; char *s = str(p, n); const char *u = s;
#ifdef _WIN32
    if (strstr(s, "Microphone")) u = "ms-settings:privacy-microphone"; else if (strstr(s, "x-apple")) u = "ms-settings:sound"; SDL_OpenURL(u);
#else
    if (strstr(s, "x-apple")) { static const char *const a[][3] = { { "gnome-control-center", "sound" }, { "systemsettings", "kcm_pulseaudio" }, { "cinnamon-settings", "sound" }, { "pavucontrol" } }; for (int i = 0; i < 4; i++) { SDL_Process *q = SDL_CreateProcess((const char *const *)a[i], false); if (q) { SDL_DestroyProcess(q); break; } } } else SDL_OpenURL(u);
#endif
    free(s); }
void sh_reveal(const uint8_t *p, size_t n) { if (testing()) return; char *s = str(p, n);
#ifdef _WIN32
    for (char *c = s; *c; c++) if (*c == '/') *c = '\\'; char a[2300]; snprintf(a, sizeof a, "/select,\"%s\"", s); wchar_t w[2300]; MultiByteToWideChar(CP_UTF8, 0, a, -1, w, 2300); ShellExecuteW(NULL, L"open", L"explorer.exe", w, NULL, SW_SHOWNORMAL);
#else
    char *c = strrchr(s, '/'); if (c) *c = 0; char u[2300]; snprintf(u, sizeof u, "file://%s", s); SDL_OpenURL(u);
#endif
    free(s); }
void sh_recent(const uint8_t *p, size_t n) {}
void sh_say(const uint8_t *p, size_t n) {}
typedef struct { uint32_t tag; char *c; } Run;
static int SDLCALL run(void *u) { Run *r = u;
#ifdef _WIN32
    for (char *c = r->c; *c; c++) if (*c == '\'') *c = '"'; char line[4096]; snprintf(line, sizeof line, "cmd.exe /d /s /c \"%s\"", r->c); wchar_t w[4096]; MultiByteToWideChar(CP_UTF8, 0, line, -1, w, 4096); STARTUPINFOW si = { sizeof si }; PROCESS_INFORMATION pi; DWORD code = 1;
    if (CreateProcessW(NULL, w, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) { if (WaitForSingleObject(pi.hProcess, 25000)) TerminateProcess(pi.hProcess, 1); WaitForSingleObject(pi.hProcess, 1000); GetExitCodeProcess(pi.hProcess, &code); CloseHandle(pi.hProcess); CloseHandle(pi.hThread); }
#else
    const char *sh = getenv("SHELL"); const char *a[] = { sh ? sh : "/bin/sh", "-lic", r->c, NULL }; SDL_Process *q = SDL_CreateProcess(a, false); int code = 1; if (q) { for (int i = 0; i < 250 && !SDL_WaitProcess(q, false, &code); i++) { code = 1; SDL_Delay(100); } SDL_KillProcess(q, true); SDL_DestroyProcess(q); }
#endif
    push((Ev){ .kind = EV_DIALOG, .a = r->tag, .b = (uint32_t)code }, NULL); free(r->c); free(r); return 0; }
void sh_run(uint32_t tag, const uint8_t *p, size_t n) { Run *r = malloc(sizeof *r); *r = (Run){ tag, str(p, n) }; SDL_DetachThread(SDL_CreateThread(run, "run", r)); }

static void open_pop(int kind, uint32_t tag, float x, float y) {
    g_pop.on = true; g_pop.kind = kind; g_pop.tag = tag; g_pop.scroll = 0; float w = 150, h = 12, on = -1; nvgFontFaceId(vg, g_font[0]); nvgFontSize(vg, 14 * g_em[0]);
    for (int i = 0; i < g_pop.n; i++) { float k = nvgTextBounds(vg, 0, 0, g_pop.it[i].title, NULL, NULL) + 56 + (*g_pop.it[i].keys ? nvgTextBounds(vg, 0, 0, g_pop.it[i].keys, NULL, NULL) + 24 : 0); w = MAX(w, k); if (g_pop.it[i].state == 1 && kind == 0 && on < 0) on = h; h += g_pop.it[i].id == -1 ? 11 : 30; }
    g_pop.w = MIN(w, g_w - 16); float full = h; g_pop.h = MIN(h, g_h - 16); g_pop.x = MAX(8, MIN(x, g_w - g_pop.w - 8)); g_pop.y = MAX(8, MIN(y, g_h - g_pop.h - 8)); if (on > g_pop.h - 40) g_pop.scroll = MIN(on - g_pop.h / 2, full - g_pop.h); dirty();
}
static uint32_t g_file_tag; static char g_kind[64];
static void SDLCALL on_file(void *u, const char *const *f, int k) { bool y = f && *f; char s[2100] = ""; if (y) { snprintf(s, sizeof s, "%s", *f); if (*g_kind && !strstr(*f, g_kind)) { strcat(s, g_kind); } for (char *c = s; *c; c++) if (*c == '\\') *c = '/'; } push((Ev){ .kind = EV_DIALOG, .a = g_file_tag, .b = y }, s); }
static void answer(int b) { g_ask.on = false; SDL_StopTextInput(g_win); push((Ev){ .kind = EV_DIALOG, .a = g_ask.tag, .b = b }, g_ask.input ? g_ask.e.text : ""); dirty(); }
static void job(Job *j) {
    char *l[64]; static SDL_DialogFileFilter f[4];
    switch (j->kind) {
    case 1: { int n = lines(j->a, l, 64), app = 0; g_mn = 0; char *all = j->a; (void)all; Menu *m = NULL; static Item first[8]; int fn = 0; char *rest = NULL;
        // More lines than one call takes: go on until the text ends.
        for (int from = 0; n > 0;) { for (int i = 0; i < n; i++) { char *s = l[i]; if (!*s) continue; if (*s == '#') { if (g_mn < 12) { m = &g_menu[g_mn++]; m->n = 0; snprintf(m->title, sizeof m->title, "%s", s + 1); } continue; }
                Item t = { -1 }; if (strcmp(s, "-")) { char *a = strchr(s, '|'), *b = a ? strchr(a + 1, '|') : NULL, *c = b ? strchr(b + 1, '|') : NULL; if (!c) continue; *a = *b = *c = 0; t.id = atoi(s); snprintf(t.title, sizeof t.title, "%s", a + 1); snprintf(t.keys, sizeof t.keys, "%s", b + 1); t.state = atoi(c + 1); }
                if (m) { if (m->n < 40) m->it[m->n++] = t; } else if (fn < 8 && t.id != -1) first[fn++] = t; }
            (void)from; (void)rest; if (n < 64) break; char *end = l[63] + strlen(l[63]) + 1; if (!g_mn || !*end) break; n = lines(end, l, 64); }
        if (g_mn) { Menu *x = &g_menu[0]; x->it[x->n++] = (Item){ -1 }; for (int i = 0; i < fn && x->n < 39; i++) x->it[x->n++] = first[i]; Item q = { 9999, 0, "Quit", "cmd+q" }; if (x->n < 40) x->it[x->n++] = q; } (void)app; dirty(); break; }
    case 2: { int n = lines(j->a, l, 64); g_pop.n = n; for (int i = 0; i < n; i++) { Item t = { i }; if (!strcmp(l[i], "-")) t.id = -1; else { t.state = *l[i] == '*'; snprintf(t.title, sizeof t.title, "%s", l[i] + t.state); ctrl(t.title, sizeof t.title); } g_pop.it[i] = t; } open_pop(0, j->tag, j->x, j->y); break; }
    case 3: { memset(&g_ask, 0, sizeof g_ask); g_ask.on = true; g_ask.tag = j->tag; snprintf(g_ask.title, 256, "%s", j->a); snprintf(g_ask.body, 512, "%s", j->b); ctrl(g_ask.title, 256); ctrl(g_ask.body, 512); g_ask.input = *j->d; snprintf(g_ask.e.text, 4096, "%s", j->d); g_ask.e.caret = (int)strlen(g_ask.e.text); for (char *c = j->c; c && g_ask.n < 3;) { char *e = strchr(c, '|'); if (e) *e++ = 0; snprintf(g_ask.button[g_ask.n++], 48, "%s", c); c = e; } g_focus = -1; if (g_ask.input) SDL_StartTextInput(g_win); dirty(); break; }
    case 4: g_file_tag = j->tag; *g_kind = 0;
        // A song is a folder here, as it is on the Mac, so songs open on every system.
        if (strstr(j->a, "fruitband")) { g_pop.n = 2; g_pop.it[0] = (Item){ 0, 0, "Open a song: choose its .fruitband folder…" }; g_pop.it[1] = (Item){ 1, 0, "Open a MIDI file…" }; open_pop(2, j->tag, 60, BAR + 60); }
        else { f[0] = (SDL_DialogFileFilter){ "Sound files", "wav;aif;aiff;mp3;flac;m4a;aac" }; SDL_ShowOpenFileDialog(on_file, NULL, g_win, f, 1, NULL, false); } break;
    case 5: { g_file_tag = j->tag; char *c = strchr(j->b, ','); static char k[2][16], where[2100]; if (c) { *c = 0; snprintf(k[1], 16, "%s", c + 1); } snprintf(k[0], 16, "%s", j->b); snprintf(g_kind, sizeof g_kind, ".%s", k[0]); f[0] = (SDL_DialogFileFilter){ k[0], k[0] }; f[1] = (SDL_DialogFileFilter){ k[1], k[1] }; if (c) *g_kind = 0;
        const char *d = SDL_GetUserFolder(ends(k[0], "fruitband") ? SDL_FOLDER_DOCUMENTS : SDL_FOLDER_MUSIC); snprintf(where, sizeof where, "%s%s.%s", d ? d : "", j->a, k[0]); SDL_ShowSaveFileDialog(on_file, NULL, g_win, f, c ? 2 : 1, where); break; }
    case 6: for (int i = 0; i < g_fn; i++) if (g_fields[i].id == j->tag) { *g_fields[i].e.text = 0; g_fields[i].e.caret = 0; } dirty(); break;
    case 7: for (int i = 0; i < g_fn; i++) if (g_fields[i].id == j->tag) { g_focus = i; SDL_StartTextInput(g_win); } dirty(); break;
    case 8: SDL_SetWindowTitle(g_win, j->a); break;
    case 9: { static SDL_Cursor *c[6]; static const SDL_SystemCursor k[6] = { SDL_SYSTEM_CURSOR_DEFAULT, SDL_SYSTEM_CURSOR_EW_RESIZE, SDL_SYSTEM_CURSOR_NS_RESIZE, SDL_SYSTEM_CURSOR_POINTER, SDL_SYSTEM_CURSOR_MOVE, SDL_SYSTEM_CURSOR_CROSSHAIR }; uint32_t i = j->tag < 6 ? j->tag : 0; if (!c[i]) c[i] = SDL_CreateSystemCursor(k[i]); SDL_SetCursor(c[i]); break; }
    case 10: SDL_SetClipboardText(j->a); break;
    case 12: SDL_SetWindowSize(g_win, (int)(j->x * g_scale / SDL_GetWindowPixelDensity(g_win)), (int)((j->y + BAR) * g_scale / SDL_GetWindowPixelDensity(g_win))); break;
    case 11: if (SDL_GetWindowFlags(g_win) & SDL_WINDOW_MINIMIZED) SDL_RestoreWindow(g_win); SDL_RaiseWindow(g_win); break;
    }
    free(j->a); free(j->b); free(j->c); free(j->d); free(j);
}
static void pick(void) {
    int i = g_pop.hot; g_pop.on = false; dirty(); if (i < 0) return; Item t = g_pop.it[i];
    if (g_pop.kind == 0) push((Ev){ .kind = EV_POPUP, .a = g_pop.tag, .b = t.id }, NULL); else if (g_pop.kind == 1) push((Ev){ .kind = t.id == 9999 ? EV_QUIT : EV_MENU, .a = t.id }, NULL);
    else if (t.id == 0) SDL_ShowOpenFolderDialog(on_file, NULL, g_win, NULL, false); else { static SDL_DialogFileFilter f = { "MIDI files", "mid;midi" }; SDL_ShowOpenFileDialog(on_file, NULL, g_win, &f, 1, NULL, false); }
}
static void show_menu(int i) { g_pop.n = g_menu[i].n; g_pop.menu = i; memcpy(g_pop.it, g_menu[i].it, sizeof(Item) * g_menu[i].n);
    for (int k = 0; k < g_pop.n; k++) { char *s = g_pop.it[k].keys, o[40] = ""; if (*s) { for (char *c = strtok(s, "+"); c; c = strtok(NULL, "+")) { if (*o) strcat(o, "+"); if (!strcmp(c, "cmd")) strcat(o, "Ctrl"); else if (!strcmp(c, "opt")) strcat(o, "Alt"); else { char w[16]; snprintf(w, 16, "%s", c); if (*w >= 'a' && *w <= 'z') *w -= 32; strcat(o, w); } } strcpy(s, o); } } open_pop(1, 0, g_menu[i].x, BAR); }

// ---- AI agents on this computer ---------------------------------------------------------------

static SDL_Mutex *g_am; static SDL_Condition *g_ac; static char *g_asked, *g_ans; static uint32_t g_askn, g_ansn; static _Atomic bool g_agents; static _Atomic intptr_t g_sock = -1;
static void sockets(void) {
#ifdef _WIN32
    static bool on; if (!on) { WSADATA d; WSAStartup(MAKEWORD(2, 2), &d); on = true; }
#endif
}
static bool all_in(intptr_t f, void *p, size_t n) { for (char *c = p; n;) { int k = recv(f, c, (int)MIN(n, 1u << 20), 0); if (k <= 0) return false; c += k; n -= k; } return true; }
static bool all_out(intptr_t f, const void *p, size_t n) { for (const char *c = p; n;) { int k = send(f, c, (int)MIN(n, 1u << 20),
#ifdef _WIN32
    0
#else
    MSG_NOSIGNAL
#endif
    ); if (k <= 0) return false; c += k; n -= k; } return true; }
static bool sock_name(struct sockaddr_un *a) { *a = (struct sockaddr_un){ .sun_family = AF_UNIX }; return snprintf(a->sun_path, sizeof a->sun_path, "%s/agent.sock", support()) < (int)sizeof a->sun_path; }
static void serve(intptr_t f) {
#ifdef _WIN32
    DWORD t = 30000;
#else
    struct timeval t = { 30, 0 }; struct ucred u; socklen_t ul = sizeof u; if (getsockopt(f, SOL_SOCKET, SO_PEERCRED, &u, &ul) || u.uid != getuid()) return;
#endif
    setsockopt(f, SOL_SOCKET, SO_RCVTIMEO, (void *)&t, sizeof t); uint32_t n; if (!all_in(f, &n, 4) || n > 1000000) return; char *m = malloc(n + 1); if (!all_in(f, m, n)) { free(m); return; }
    SDL_LockMutex(g_am); free(g_asked); g_asked = m; g_askn = n; free(g_ans); g_ans = NULL; push((Ev){ .kind = EV_AGENT }, NULL); double end = now() + 30; while (!g_ans && now() < end) SDL_WaitConditionTimeout(g_ac, g_am, 500);
    char *a = g_ans; uint32_t k = g_ansn; g_ans = NULL; free(g_asked); g_asked = NULL; SDL_UnlockMutex(g_am); if (!a) { a = str((const uint8_t *)"-Fruit Band is busy. Try again.", 31); k = 31; }
    if (all_out(f, &k, 4)) all_out(f, a, k); free(a);
}
static int SDLCALL listen_on(void *u) { intptr_t s = (intptr_t)u; for (;;) { intptr_t f = accept(s, NULL, NULL); if (f < 0) break; if (atomic_load(&g_agents)) serve(f); close_sock(f); } return 0; }
static void drop_sock(const char *p) {
#ifdef _WIN32
    DeleteFileA(p);
#else
    unlink(p);
#endif
}
uint32_t sh_agents(uint32_t on) {
    sockets(); struct sockaddr_un a; if (!sock_name(&a)) return 0; intptr_t s = atomic_load(&g_sock);
    if (!on) { atomic_store(&g_agents, false); if (s >= 0) { atomic_store(&g_sock, -1); shutdown(s, 2); close_sock(s); } drop_sock(a.sun_path); return 1; } if (s >= 0) return 1;
    s = socket(AF_UNIX, SOCK_STREAM, 0); drop_sock(a.sun_path);
#ifndef _WIN32
    mode_t old = umask(0177);
#endif
    int bad = bind(s, (struct sockaddr *)&a, sizeof a);
#ifndef _WIN32
    umask(old);
#endif
    if (bad || listen(s, 8)) { close_sock(s); return 0; } atomic_store(&g_sock, s); atomic_store(&g_agents, true); SDL_DetachThread(SDL_CreateThread(listen_on, "agents", (void *)s)); return 1;
}
uint32_t sh_agent_take(uint8_t *out, size_t n) { SDL_LockMutex(g_am); uint32_t k = g_asked && g_askn <= n ? g_askn : 0; if (k) memcpy(out, g_asked, k); SDL_UnlockMutex(g_am); return k; }
void sh_agent_reply(const uint8_t *p, size_t n) { SDL_LockMutex(g_am); if (g_asked) { free(g_ans); g_ans = str(p, n); g_ansn = (uint32_t)n; SDL_SignalCondition(g_ac); } SDL_UnlockMutex(g_am); }
uint32_t sh_agent_call(const uint8_t *p, size_t n, uint8_t *out, size_t on) {
    sockets(); struct sockaddr_un a; if (!sock_name(&a)) return 0; uint32_t k = (uint32_t)n, got = 0; intptr_t f = -1;
    for (int i = 0; i < 40; i++) { f = socket(AF_UNIX, SOCK_STREAM, 0); if (!connect(f, (struct sockaddr *)&a, sizeof a)) break; close_sock(f); f = -1; if (getenv("SWARA_HOME")) return 0;
        // The app is closed, or its door is: start it once. A second copy shows the first and leaves.
        if (i == 0) { const char *c[] = { program(), "--quiet", NULL }; SDL_Process *q = SDL_CreateProcess(c, false); if (q) SDL_DestroyProcess(q); } SDL_Delay(250); }
    if (f < 0) return 0; if (all_out(f, &k, 4) && all_out(f, p, n) && all_in(f, &k, 4) && k <= on && all_in(f, out, k)) got = k; close_sock(f); return got;
}
uint32_t sh_line_in(uint8_t *out, size_t n) { size_t k = 0; int c; while ((c = getc(stdin)) != EOF) { if (c == '\n') { if (k && out[k - 1] == '\r') k--; if (k < n) out[k++] = '\n'; return (uint32_t)k; } if (k < n - 1) out[k++] = c; } return 0; }
void sh_line_out(const uint8_t *p, size_t n) { fwrite(p, 1, n, stdout); fputc('\n', stdout); fflush(stdout); }

// ---- One window: a second start hands its song to the first --------------------------------------

static bool door_name(struct sockaddr_un *a) { sockets(); *a = (struct sockaddr_un){ .sun_family = AF_UNIX }; return snprintf(a->sun_path, sizeof a->sun_path, "%s/open.sock", support()) < (int)sizeof a->sun_path; }
static char *whole_path(const char *p) { if (p[0] == '/' || p[0] == '\\' || (p[0] && p[1] == ':')) return SDL_strdup(p); char *d = SDL_GetCurrentDirectory(), *o = NULL; SDL_asprintf(&o, "%s%s", d ? d : "", p); SDL_free(d); return o; }
/// True when Fruit Band is already open and has taken the songs.
static bool handed_over(int argc, char **argv) {
    struct sockaddr_un a; if (!door_name(&a)) return false; bool quiet = false, sent = false; for (int i = 1; i < argc; i++) if (!strcmp(argv[i], "--quiet")) quiet = true;
    for (int i = 1; i <= argc; i++) { if (i < argc ? argv[i][0] == '-' : sent) continue; intptr_t f = socket(AF_UNIX, SOCK_STREAM, 0); if (connect(f, (struct sockaddr *)&a, sizeof a)) { close_sock(f); return sent; }
        char *w = i < argc ? whole_path(argv[i]) : SDL_strdup(quiet ? "-" : ""); uint32_t n = (uint32_t)strlen(w); if (all_out(f, &n, 4) && all_out(f, w, n)) sent = true; SDL_free(w); close_sock(f); }
    return sent;
}
static int SDLCALL doorman(void *u) { intptr_t s = (intptr_t)u; for (;;) { intptr_t f = accept(s, NULL, NULL); if (f < 0) { SDL_Delay(200); continue; }
#ifdef _WIN32
        DWORD t = 2000; bool mine = true;
#else
        struct timeval t = { 2, 0 }; struct ucred c; socklen_t cl = sizeof c; bool mine = !getsockopt(f, SOL_SOCKET, SO_PEERCRED, &c, &cl) && c.uid == getuid();
#endif
        setsockopt(f, SOL_SOCKET, SO_RCVTIMEO, (void *)&t, sizeof t); uint32_t n = 0; char w[2100]; if (mine && all_in(f, &n, 4) && n < sizeof w && all_in(f, w, n)) { w[n] = 0; if (n > 1) push((Ev){ .kind = EV_OPEN }, w); if (strcmp(w, "-")) later((Job){ .kind = 11 }); } close_sock(f); } return 0; }
static void open_door(void) { struct sockaddr_un a; if (!door_name(&a)) return; intptr_t s = socket(AF_UNIX, SOCK_STREAM, 0); drop_sock(a.sun_path);
#ifndef _WIN32
    mode_t old = umask(0177);
#endif
    int bad = bind(s, (struct sockaddr *)&a, sizeof a);
#ifndef _WIN32
    umask(old);
#endif
    if (bad || listen(s, 4)) close_sock(s); else SDL_DetachThread(SDL_CreateThread(doorman, "door", (void *)s)); }

// ---- The window -------------------------------------------------------------------------------

/// The app knows keys by the numbers a Mac gives them, which name places on the keyboard and not letters.
static int mac_key(SDL_Scancode s) {
    static const uint8_t letter[26] = { 0, 11, 8, 2, 14, 3, 5, 4, 34, 38, 40, 37, 46, 45, 31, 35, 12, 15, 1, 17, 32, 9, 13, 7, 16, 6 }, digit[10] = { 18, 19, 20, 21, 23, 22, 26, 28, 25, 29 };
    if (s >= SDL_SCANCODE_A && s <= SDL_SCANCODE_Z) return letter[s - SDL_SCANCODE_A]; if (s >= SDL_SCANCODE_1 && s <= SDL_SCANCODE_0) return digit[s - SDL_SCANCODE_1];
    switch (s) { case SDL_SCANCODE_RETURN: return 36; case SDL_SCANCODE_ESCAPE: return 53; case SDL_SCANCODE_BACKSPACE: return 51; case SDL_SCANCODE_DELETE: return 117; case SDL_SCANCODE_TAB: return 48; case SDL_SCANCODE_SPACE: return 49; case SDL_SCANCODE_MINUS: return 27; case SDL_SCANCODE_EQUALS: return 24; case SDL_SCANCODE_LEFTBRACKET: return 33; case SDL_SCANCODE_RIGHTBRACKET: return 30; case SDL_SCANCODE_BACKSLASH: case SDL_SCANCODE_NONUSHASH: return 42; case SDL_SCANCODE_SEMICOLON: return 41; case SDL_SCANCODE_APOSTROPHE: return 39; case SDL_SCANCODE_GRAVE: return 50; case SDL_SCANCODE_COMMA: return 43; case SDL_SCANCODE_PERIOD: return 47; case SDL_SCANCODE_SLASH: return 44; case SDL_SCANCODE_LEFT: return 123; case SDL_SCANCODE_RIGHT: return 124; case SDL_SCANCODE_DOWN: return 125; case SDL_SCANCODE_UP: return 126; case SDL_SCANCODE_HOME: return 115; case SDL_SCANCODE_END: return 119; case SDL_SCANCODE_PAGEUP: return 116; case SDL_SCANCODE_PAGEDOWN: return 121; case SDL_SCANCODE_KP_ENTER: return 76; default: return -1; }
}
static uint32_t mods(void) { SDL_Keymod m = SDL_GetModState(); return (m & SDL_KMOD_SHIFT ? 1 : 0) | (m & SDL_KMOD_ALT ? 4 : 0) | (m & (SDL_KMOD_CTRL | SDL_KMOD_GUI) ? 8 : 0); }
/// A menu entry with this key, or 0.
static int shortcut(SDL_Keycode k, uint32_t m) {
    char name[16] = ""; if (k >= 33 && k < 127) { name[0] = (char)k; } else if (k == SDLK_LEFT) strcpy(name, "left"); else if (k == SDLK_RIGHT) strcpy(name, "right"); else if (k == SDLK_BACKSPACE || k == SDLK_DELETE) strcpy(name, "delete"); if (k == '=' && m & 8) strcpy(name, "plus"); if (!*name) return 0;
    for (int i = 0; i < g_mn; i++) for (int j = 0; j < g_menu[i].n; j++) { Item *t = &g_menu[i].it[j]; if (t->id < 0 || !*t->keys || t->state == 2) continue; char s[40]; strcpy(s, t->keys); uint32_t want = 0; char *last = s; for (char *c = strtok(s, "+"); c; c = strtok(NULL, "+")) { last = c; want |= !strcmp(c, "cmd") ? 8 : !strcmp(c, "shift") ? 1 : !strcmp(c, "opt") ? 4 : !strcmp(c, "ctrl") ? 8 : 0; } if (!strcmp(last, name) && want == m) return t->id; }
    return 0;
}
static void sized(void) { int pw, ph; SDL_GetWindowSizeInPixels(g_win, &pw, &ph); g_scale = SDL_GetWindowDisplayScale(g_win); if (g_scale <= 0) g_scale = 1; if (getenv("SWARA_SCALE")) g_scale = atof(getenv("SWARA_SCALE")); g_w = pw / g_scale; g_h = ph / g_scale; push((Ev){ .kind = EV_SIZE, .x = g_w, .y = g_h - BAR }, NULL); dirty(); }
static bool type_into(Edit *e, SDL_KeyboardEvent *k, bool *done) {
    int n = (int)strlen(e->text); bool c = k->mod & SDL_KMOD_CTRL; *done = false;
    #define STEP_BACK(i) do { i--; } while (i > 0 && ((unsigned char)e->text[i] & 0xC0) == 0x80)
    if (k->key == SDLK_BACKSPACE && e->caret > 0) { int a = e->caret; if (c) a = 0; else STEP_BACK(a); memmove(e->text + a, e->text + e->caret, n - e->caret + 1); e->caret = a; return true; }
    if (k->key == SDLK_DELETE && e->caret < n) { int a = e->caret + 1; while (((unsigned char)e->text[a] & 0xC0) == 0x80) a++; memmove(e->text + e->caret, e->text + a, n - a + 1); return true; }
    if (k->key == SDLK_LEFT && e->caret > 0) STEP_BACK(e->caret); if (k->key == SDLK_RIGHT && e->caret < n) { e->caret++; while (((unsigned char)e->text[e->caret] & 0xC0) == 0x80) e->caret++; } if (k->key == SDLK_HOME) e->caret = 0; if (k->key == SDLK_END) e->caret = n;
    if (c && k->key == SDLK_C) SDL_SetClipboardText(e->text); if (c && k->key == SDLK_X) { SDL_SetClipboardText(e->text); *e->text = 0; e->caret = 0; return true; }
    if (c && k->key == SDLK_V) { char *t = SDL_GetClipboardText(); for (char *q = t; *q; q++) if (*q == '\n' || *q == '\r') *q = ' '; int m = (int)strlen(t); if (n + m < 4095) { memmove(e->text + e->caret + m, e->text + e->caret, n - e->caret + 1); memcpy(e->text + e->caret, t, m); e->caret += m; } SDL_free(t); return true; }
    *done = k->key == SDLK_RETURN || k->key == SDLK_KP_ENTER; return false;
}
static void put_text(Edit *e, const char *t) { int n = (int)strlen(e->text), m = (int)strlen(t); if (n + m >= 4095) return; memmove(e->text + e->caret + m, e->text + e->caret, n - e->caret + 1); memcpy(e->text + e->caret, t, m); e->caret += m; }
static void unfocus(void) { if (g_focus >= 0) { g_focus = -1; SDL_StopTextInput(g_win); dirty(); } }
static void event(SDL_Event *e) {
    float k = g_win ? SDL_GetWindowPixelDensity(g_win) / g_scale : 1; bool done;
    switch (e->type) {
    case SDL_EVENT_USER: if (e->user.code == 1) job(e->user.data1); break;
    case SDL_EVENT_QUIT: case SDL_EVENT_WINDOW_CLOSE_REQUESTED: push((Ev){ .kind = EV_QUIT }, NULL); break;
    case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED: case SDL_EVENT_WINDOW_DISPLAY_SCALE_CHANGED: sized(); break;
    case SDL_EVENT_WINDOW_EXPOSED: dirty(); break;
    case SDL_EVENT_WINDOW_FOCUS_LOST: push((Ev){ .kind = EV_BLUR }, NULL); break;
    case SDL_EVENT_WINDOW_MOUSE_LEAVE: g_mx = g_my = -1; push((Ev){ .kind = EV_MOVE, .x = -1, .y = -1 }, NULL); dirty(); break;
    case SDL_EVENT_SYSTEM_THEME_CHANGED: push((Ev){ .kind = EV_THEME }, NULL); break;
    case SDL_EVENT_AUDIO_DEVICE_ADDED: case SDL_EVENT_AUDIO_DEVICE_REMOVED: case SDL_EVENT_AUDIO_DEVICE_FORMAT_CHANGED: measure(); push((Ev){ .kind = EV_DEVICES }, NULL); break;
    case SDL_EVENT_MOUSE_MOTION: { float was = g_my; g_mx = e->motion.x * k; g_my = e->motion.y * k; if (g_pop.on && g_pop.kind == 1 && g_my < BAR) for (int i = 0; i < g_mn; i++) if (g_mx >= g_menu[i].x && g_mx < g_menu[i].x + g_menu[i].w && g_pop.menu != i) show_menu(i); if (g_pop.on || g_ask.on) { dirty(); break; } if (g_my < BAR || was < BAR) dirty(); push((Ev){ .kind = EV_MOVE, .c = mods(), .x = g_mx, .y = g_my - BAR }, NULL); break; }
    case SDL_EVENT_MOUSE_BUTTON_DOWN: { g_mx = e->button.x * k; g_my = e->button.y * k; float x = g_mx, y = g_my; int b = e->button.button == SDL_BUTTON_RIGHT;
        if (g_ask.on) { for (int i = 0; i < g_ask.n; i++) if (y >= g_ask.by && y < g_ask.by + 36 && x >= g_ask.bx[i] && x < g_ask.bx[i] + g_ask.bw[i]) { answer(i + 1); break; } break; }
        if (g_pop.on) { bool in = x >= g_pop.x && x < g_pop.x + g_pop.w && y >= g_pop.y && y < g_pop.y + g_pop.h; if (in) { draw(); if (g_pop.hot >= 0) pick(); } else { g_pop.on = false; dirty(); } break; }
        if (y < BAR) { for (int i = 0; i < g_mn; i++) if (x >= g_menu[i].x && x < g_menu[i].x + g_menu[i].w) show_menu(i); break; }
        for (int i = 0; i < g_fn; i++) { struct Field *f = &g_fields[i]; if (f->seen + 1 >= g_frame && x >= f->x && x < f->x + f->w && y - BAR >= f->y && y - BAR < f->y + f->h) { bool sheet = false; SDL_LockMutex(g_pm); for (int q = 0; q < g_pn; q++) if (g_p[q].id >= 500 && x >= g_p[q].x && x < g_p[q].x + g_p[q].w && y - BAR >= g_p[q].y && y - BAR < g_p[q].y + g_p[q].h) sheet = true; SDL_UnlockMutex(g_pm); if (sheet) break; if (x > f->x + f->w - 30 && *f->e.text) { *f->e.text = 0; f->e.caret = 0; push((Ev){ .kind = EV_FIELD, .a = f->id }, ""); } g_focus = i; SDL_StartTextInput(g_win); f->e.caret = (int)strlen(f->e.text); dirty(); return; } }
        unfocus(); if (!testing()) SDL_CaptureMouse(true); push((Ev){ .kind = EV_DOWN, .a = b, .b = e->button.clicks, .c = mods(), .x = x, .y = y - BAR }, NULL); break; }
    case SDL_EVENT_MOUSE_BUTTON_UP: if (!testing()) SDL_CaptureMouse(false); push((Ev){ .kind = EV_UP, .a = e->button.button == SDL_BUTTON_RIGHT, .c = mods(), .x = e->button.x * k, .y = e->button.y * k - BAR }, NULL); break;
    case SDL_EVENT_MOUSE_WHEEL: if (g_pop.on) { float h = 12; for (int i = 0; i < g_pop.n; i++) h += g_pop.it[i].id == -1 ? 11 : 30; g_pop.scroll = MAX(0, MIN(h - g_pop.h, g_pop.scroll - e->wheel.y * 30)); dirty(); break; } if (g_ask.on) break; { bool sh = SDL_GetModState() & SDL_KMOD_SHIFT; float dx = -e->wheel.x * 40, dy = e->wheel.y * 40; push((Ev){ .kind = EV_WHEEL, .c = mods(), .x = g_mx, .y = g_my - BAR, .z = sh ? dy : dx, .w = sh ? 0 : dy }, NULL); } break;
    case SDL_EVENT_PINCH_UPDATE: push((Ev){ .kind = EV_PINCH, .x = g_mx, .y = g_my - BAR, .z = e->pinch.scale - 1 }, NULL); break;
    case SDL_EVENT_TEXT_INPUT: if (g_ask.on && g_ask.input) put_text(&g_ask.e, e->text.text); else if (g_focus >= 0) { put_text(&g_fields[g_focus].e, e->text.text); push((Ev){ .kind = EV_FIELD, .a = g_fields[g_focus].id }, g_fields[g_focus].e.text); } dirty(); break;
    case SDL_EVENT_KEY_DOWN: {
        if (g_ask.on) { if (e->key.key == SDLK_ESCAPE) answer(g_ask.n); else if (g_ask.input) { type_into(&g_ask.e, &e->key, &done); if (done) answer(1); dirty(); } else if (e->key.key == SDLK_RETURN) answer(1); break; }
        if (g_pop.on) { SDL_Keycode q = e->key.key; if (q == SDLK_ESCAPE) { g_pop.on = false; dirty(); } else if (q == SDLK_RETURN || q == SDLK_KP_ENTER || q == SDLK_SPACE) { draw(); if (g_pop.hot >= 0) pick(); }
            else if (g_pop.kind == 1 && (q == SDLK_LEFT || q == SDLK_RIGHT)) { show_menu((g_pop.menu + (q == SDLK_LEFT ? g_mn - 1 : 1)) % g_mn); g_mx = g_pop.x + 20; g_my = g_pop.y + 8; }
            else if (q == SDLK_UP || q == SDLK_DOWN) { draw(); int step = q == SDLK_UP ? -1 : 1, i = g_pop.hot < 0 && step < 0 ? g_pop.n : g_pop.hot; do i += step; while (i >= 0 && i < g_pop.n && (g_pop.it[i].id == -1 || (g_pop.kind == 1 && g_pop.it[i].state == 2))); if (i >= 0 && i < g_pop.n) { float at = 6; for (int t = 0; t < i; t++) at += g_pop.it[t].id == -1 ? 11 : 30; if (at - g_pop.scroll < 6) g_pop.scroll = at - 6; if (at + 36 - g_pop.scroll > g_pop.h) g_pop.scroll = at + 36 - g_pop.h; g_mx = g_pop.x + 20; g_my = g_pop.y + at - g_pop.scroll + 15; dirty(); } } break; }
        if (g_focus >= 0) { struct Field *f = &g_fields[g_focus]; if (e->key.key == SDLK_ESCAPE) { *f->e.text = 0; f->e.caret = 0; push((Ev){ .kind = EV_FIELD, .a = f->id }, ""); unfocus(); break; } if (type_into(&f->e, &e->key, &done)) push((Ev){ .kind = EV_FIELD, .a = f->id }, f->e.text); if (done) { push((Ev){ .kind = EV_FIELD_END, .a = f->id, .b = 1 }, f->e.text); unfocus(); } dirty(); break; }
        int m = mods(), id = e->key.repeat ? 0 : shortcut(e->key.key, m); if (id == 9999) push((Ev){ .kind = EV_QUIT }, NULL); else if (id) push((Ev){ .kind = EV_MENU, .a = id }, NULL); else { int c = mac_key(e->key.scancode); if (c >= 0) push((Ev){ .kind = EV_KEY, .a = c, .b = e->key.repeat, .c = m }, NULL); push((Ev){ .kind = EV_MODS, .c = m }, NULL); } break; }
    case SDL_EVENT_KEY_UP: { int c = mac_key(e->key.scancode); if (c >= 0) push((Ev){ .kind = EV_KEYUP, .a = c, .c = mods() }, NULL); push((Ev){ .kind = EV_MODS, .c = mods() }, NULL); break; }
    case SDL_EVENT_DROP_FILE: push((Ev){ .kind = EV_OPEN, .b = 1, .x = e->drop.x * k, .y = e->drop.y * k - BAR }, e->drop.data); break;
    }
}
static void shot(const char *f) { int w, h; draw(); glFinish(); SDL_GetWindowSizeInPixels(g_win, &w, &h); uint8_t *b = malloc(w * h * 4), *o = malloc(w * h * 4); glPixelStorei(GL_PACK_ALIGNMENT, 1); glReadPixels(0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, b); for (int y = 0; y < h; y++) memcpy(o + y * w * 4, b + (h - 1 - y) * w * 4, w * 4); SDL_Surface *s = SDL_CreateSurfaceFrom(w, h, SDL_PIXELFORMAT_RGBX32, o, w * 4); if (!SDL_SaveBMP(s, f)) fprintf(stderr, "no picture: %s\n", SDL_GetError()); SDL_DestroySurface(s); free(b); free(o); }
static _Atomic bool g_done; static char *g_shot; static SDL_Semaphore *g_shown;
static int SDLCALL script(void *u) {
    char *all = SDL_LoadFile(u, NULL); if (!all) return 0;
    for (char *l = strtok(all, "\r\n"); l; l = strtok(NULL, "\r\n")) { char c[16] = "", rest[1024] = ""; float a = 0, b = 0, x = 0, y = 0; sscanf(l, "%15s %1023s", c, rest); sscanf(l, "%*s %f %f %f %f", &a, &b, &x, &y); int m = (int)x;
        if (!strcmp(c, "wait")) SDL_Delay((int)a); else if (!strcmp(c, "shot")) { g_shot = rest; dirty(); SDL_WaitSemaphore(g_shown); }
        else if (!strcmp(c, "click") || !strcmp(c, "double") || !strcmp(c, "right")) { uint32_t bt = *c == 'r'; push((Ev){ .kind = EV_MOVE, .x = a, .y = b }, NULL); SDL_Delay(20); push((Ev){ .kind = EV_DOWN, .a = bt, .b = *c == 'd' ? 2 : 1, .c = m, .x = a, .y = b }, NULL); SDL_Delay(30); push((Ev){ .kind = EV_UP, .a = bt, .x = a, .y = b }, NULL); }
        else if (!strcmp(c, "down")) push((Ev){ .kind = EV_DOWN, .b = 1, .c = m, .x = a, .y = b }, NULL); else if (!strcmp(c, "move")) push((Ev){ .kind = EV_MOVE, .c = m, .x = a, .y = b }, NULL); else if (!strcmp(c, "up")) push((Ev){ .kind = EV_UP, .x = a, .y = b }, NULL);
        else if (!strcmp(c, "key")) push((Ev){ .kind = EV_KEY, .a = (uint32_t)a, .c = (uint32_t)b }, NULL); else if (!strcmp(c, "keyup")) push((Ev){ .kind = EV_KEYUP, .a = (uint32_t)a }, NULL); else if (!strcmp(c, "menu")) push((Ev){ .kind = EV_MENU, .a = (uint32_t)a }, NULL); else if (!strcmp(c, "wheel")) push((Ev){ .kind = EV_WHEEL, .x = a, .y = b, .z = x, .w = y }, NULL); else if (!strcmp(c, "midi")) push((Ev){ .kind = EV_MIDI, .a = (uint32_t)a >> 4, .b = (uint32_t)b, .c = m }, NULL); else if (!strcmp(c, "answer")) push((Ev){ .kind = EV_DIALOG, .a = (uint32_t)a, .b = (uint32_t)b }, "");
        else if (!strcmp(c, "size")) later((Job){ .kind = 12, .x = a, .y = b }); else if (!strcmp(c, "search")) { snprintf(g_fields[0].e.text, 4096, "%s", strlen(l) > 7 ? l + 7 : ""); g_fields[0].e.caret = (int)strlen(g_fields[0].e.text); push((Ev){ .kind = EV_FIELD, .a = 1 }, g_fields[0].e.text); }
        // Real presses, through the window's own code.
        else if (!strcmp(c, "press")) { SDL_Event e = { .type = SDL_EVENT_MOUSE_MOTION }; float d = g_scale / SDL_GetWindowPixelDensity(g_win); e.motion.x = a * d; e.motion.y = b * d; SDL_PushEvent(&e); SDL_Delay(30); e = (SDL_Event){ .type = SDL_EVENT_MOUSE_BUTTON_DOWN }; e.button.button = 1; e.button.clicks = 1; e.button.x = a * d; e.button.y = b * d; SDL_PushEvent(&e); SDL_Delay(40); e.type = SDL_EVENT_MOUSE_BUTTON_UP; SDL_PushEvent(&e); }
        else if (!strcmp(c, "type")) { static char t[64][32]; static int at; SDL_Event e = { .type = SDL_EVENT_TEXT_INPUT }; snprintf(t[at %= 64], 32, "%s", rest); e.text.text = t[at++]; SDL_PushEvent(&e); } else if (!strcmp(c, "real")) { SDL_Event e = { .type = SDL_EVENT_KEY_DOWN }; e.key.scancode = SDL_GetScancodeFromName(rest); e.key.key = SDL_GetKeyFromScancode(e.key.scancode, 0, false); SDL_PushEvent(&e); SDL_Delay(60); e.type = SDL_EVENT_KEY_UP; SDL_PushEvent(&e); }
        else if (!strcmp(c, "exit")) { double mb = 0;
#ifdef _WIN32
            PROCESS_MEMORY_COUNTERS_EX q; GetProcessMemoryInfo(GetCurrentProcess(), (void *)&q, sizeof q); mb = q.WorkingSetSize / 1048576.0;
#else
            FILE *f = fopen("/proc/self/statm", "r"); long s, r = 0; if (f) { if (fscanf(f, "%ld %ld", &s, &r) != 2) r = 0; fclose(f); } mb = r * 4096 / 1048576.0;
#endif
            fprintf(stderr, "sound %.1f%% busy, worst %.0f%%, %u late, delay %.0f ms; app %.0f rounds, %.0f over 30 ms, slowest %.1f ms, memory %.0f MB\n", g_time > 0 ? 100 * g_busy / g_time : 0, 100 * g_worst, g_late, g_behind * 1000, g_rounds, g_gaps, g_slow * 1000, mb); fflush(stderr); _Exit(0); } }
    return 0;
}
void sh_quit(void) { while (atomic_load(&g_keeping)) SDL_Delay(20); atomic_store(&g_done, true); dirty(); }
static int SDLCALL app(void *u) { swa_thread_enter(); swe_thread_enter(); for (int i = 0; i < 5; i++) { if (swara_app()) break; const char *m = swa_last_trap_msg(); fprintf(stderr, "Fruit Band: the app stopped: %s\n", m ? m : "?"); push((Ev){ .kind = EV_SIZE, .x = g_w, .y = g_h - BAR, .b = 1 }, NULL); } sh_quit(); return 0; }
/// How much larger NanoVG's font size is than the size people mean.
static float em_of(const uint8_t *f) { int n = f[4] << 8 | f[5]; float up = 1000; int a = 1000, d = 0; for (int i = 0; i < n; i++) { const uint8_t *t = f + 12 + i * 16; uint32_t o = t[8] << 24 | t[9] << 16 | t[10] << 8 | t[11]; if (!memcmp(t, "head", 4)) up = f[o + 18] << 8 | f[o + 19]; if (!memcmp(t, "hhea", 4)) { a = (int16_t)(f[o + 4] << 8 | f[o + 5]); d = (int16_t)(f[o + 6] << 8 | f[o + 7]); } } return (a - d) / up; }
static int font(const char *name, float *em) { char *f = own(name); size_t n; uint8_t *d = SDL_LoadFile(f, &n); SDL_free(f); if (!d) { fprintf(stderr, "Fruit Band: no font %s\n", name); return -1; } if (em) *em = em_of(d); return nvgCreateFontMem(vg, name, d, (int)n, 0); }

#ifdef _WIN32
/// Says where the program broke: module and place in it, first the spot and then its callers.
static LONG WINAPI broke(EXCEPTION_POINTERS *x) {
    void *at[24]; int n = CaptureStackBackTrace(0, 24, at, NULL); fprintf(stderr, "Fruit Band broke: %08lx", x->ExceptionRecord->ExceptionCode);
    for (int i = -1; i < n; i++) { void *p = i < 0 ? x->ExceptionRecord->ExceptionAddress : at[i]; HMODULE m = NULL; char f[MAX_PATH] = "?"; GetModuleHandleExA(6, p, &m); if (m) GetModuleFileNameA(m, f, MAX_PATH); char *b = strrchr(f, '\\'); fprintf(stderr, " %s+%llx", b ? b + 1 : f, (unsigned long long)((char *)p - (char *)m)); }
    fputc('\n', stderr); fflush(stderr); return EXCEPTION_EXECUTE_HANDLER;
}
#endif
/// The window opens where it was closed.
static void keep_window(void) { if (testing()) return; int x, y, w, h; bool big = SDL_GetWindowFlags(g_win) & SDL_WINDOW_MAXIMIZED; static int was[4]; if (!big || !was[2]) { SDL_GetWindowPosition(g_win, &x, &y); SDL_GetWindowSize(g_win, &w, &h); was[0] = x; was[1] = y; was[2] = w; was[3] = h; } char s[80], f[1200]; int n = snprintf(s, sizeof s, "%d %d %d %d %d\n", was[0], was[1], was[2], was[3], big); snprintf(f, sizeof f, "%s/window.txt", support()); SDL_SaveFile(f, s, n); }
static void old_window(void) { char f[1200]; snprintf(f, sizeof f, "%s/window.txt", support()); char *s = testing() ? NULL : SDL_LoadFile(f, NULL); int x, y, w, h, big; if (s && sscanf(s, "%d %d %d %d %d", &x, &y, &w, &h, &big) == 5 && w >= 400 && h >= 300) { SDL_Point mid = { x + w / 2, y + 20 }; if (SDL_GetDisplayForPoint(&mid)) { SDL_Rect r; SDL_DisplayID d = SDL_GetDisplayForPoint(&mid); if (SDL_GetDisplayUsableBounds(d, &r) && mid.x >= r.x && mid.x < r.x + r.w && mid.y >= r.y && mid.y < r.y + r.h) { SDL_SetWindowSize(g_win, MIN(w, r.w), MIN(h, r.h)); SDL_SetWindowPosition(g_win, x, y); } } if (big) SDL_MaximizeWindow(g_win); } SDL_free(s); }
int main(int argc, char **argv) {
#ifdef _WIN32
    SetUnhandledExceptionFilter(broke);
#endif
    g_mu = SDL_CreateMutex(); g_cv = SDL_CreateCondition(); g_pm = SDL_CreateMutex(); g_am = SDL_CreateMutex(); g_ac = SDL_CreateCondition(); g_shown = SDL_CreateSemaphore(0);
    if (argc > 1 && !strcmp(argv[1], "--mcp")) {
#ifdef _WIN32
        _setmode(_fileno(stdin), _O_BINARY); _setmode(_fileno(stdout), _O_BINARY);
#endif
        swa_thread_enter(); swe_thread_enter(); return !swara_mcp(); }
#ifdef _WIN32
    if (!getenv("SWARA_HOME")) { CreateMutexW(NULL, TRUE, L"Local\\FruitBandApp"); if (GetLastError() == ERROR_ALREADY_EXISTS) { for (int i = 0; i < 20 && !handed_over(argc, argv); i++) SDL_Delay(250); return 0; } }
    timeBeginPeriod(1);
#endif
    if (handed_over(argc, argv)) return 0;
    open_door();
    SDL_SetAppMetadata("Fruit Band", "0.2.0", "online.fruitlabs.band"); if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO)) { fprintf(stderr, "Fruit Band: %s\n", SDL_GetError()); if (!SDL_Init(SDL_INIT_VIDEO)) return 1; }
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3); SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 3); SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE); SDL_GL_SetAttribute(SDL_GL_STENCIL_SIZE, 8);
    float s = SDL_GetDisplayContentScale(SDL_GetPrimaryDisplay()); if (s <= 0) s = 1; SDL_Rect r = { 0, 0, 1600, 1000 }; SDL_GetDisplayUsableBounds(SDL_GetPrimaryDisplay(), &r);
    g_win = SDL_CreateWindow("Fruit Band", (int)MIN(1480 * s, r.w * 0.94f), (int)MIN(940 * s, r.h * 0.9f), SDL_WINDOW_OPENGL | SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY | (testing() ? SDL_WINDOW_NOT_FOCUSABLE : 0));
    SDL_GLContext gl = g_win ? SDL_GL_CreateContext(g_win) : NULL; if (!gl || !load_gl() || !(vg = nvgCreateGL3(NVG_ANTIALIAS | NVG_STENCIL_STROKES))) { SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, "Fruit Band", "This computer's graphics driver is too old: OpenGL 3.3 is needed. Please update the driver.", NULL); fprintf(stderr, "Fruit Band: no OpenGL 3.3: %s\n", SDL_GetError()); return 1; }
    SDL_SetWindowMinimumSize(g_win, (int)(1120 * s), (int)(754 * s)); SDL_GL_SetSwapInterval(1); old_window();
    static const char *fonts[4] = { "Inter-Regular.ttf", "Inter-Medium.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf" }; for (int i = 0; i < 4; i++) g_font[i] = font(fonts[i], &g_em[0]); g_icon = font("lucide.ttf", &g_em[1]);
    for (g_arts = 0; g_arts < 128; g_arts++) { char n[32]; snprintf(n, sizeof n, "art/%d.png", g_arts); char *f = own(n); int a = nvgCreateImage(vg, f, NVG_IMAGE_GENERATE_MIPMAPS); SDL_free(f); if (!a) break; g_art[g_arts] = a; }
    { char *f = own("logo.png"); g_logo = nvgCreateImage(vg, f, NVG_IMAGE_GENERATE_MIPMAPS); SDL_free(f); }
    start_sound(); sized(); SDL_DetachThread(SDL_CreateThread(midi, "midi", NULL));
    SDL_PropertiesID p = SDL_CreateProperties(); SDL_SetPointerProperty(p, SDL_PROP_THREAD_CREATE_ENTRY_FUNCTION_POINTER, (void *)app); SDL_SetStringProperty(p, SDL_PROP_THREAD_CREATE_NAME_STRING, "app"); SDL_SetNumberProperty(p, SDL_PROP_THREAD_CREATE_STACKSIZE_NUMBER, 16 << 20); SDL_CreateThreadWithProperties(p);
    for (int i = 1; i < argc; i++) if (argv[i][0] != '-') { char *w = whole_path(argv[i]); push((Ev){ .kind = EV_OPEN }, w); SDL_free(w); }
    if (testing()) SDL_DetachThread(SDL_CreateThread(script, "script", getenv("SWARA_SCRIPT")));
    while (!atomic_load(&g_done)) { SDL_Event e; if (SDL_WaitEventTimeout(&e, 250)) do event(&e); while (SDL_PollEvent(&e)); if (g_shot) { char *f = g_shot; g_shot = NULL; shot(f); SDL_SignalSemaphore(g_shown); } if (atomic_load(&g_dirty)) { draw(); SDL_GL_SwapWindow(g_win); } }
    keep_window(); if (g_out) SDL_DestroyAudioStream(g_out); { struct sockaddr_un a; if (door_name(&a)) drop_sock(a.sun_path); } _Exit(0);
}
