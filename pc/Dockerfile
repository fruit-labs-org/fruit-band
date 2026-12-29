# Builds Fruit Band for Linux and Windows. The Blood parts come in ready made from build.sh.
FROM debian:trixie-slim AS source
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends curl ca-certificates unzip python3 >/dev/null
WORKDIR /src
ARG SDL=3.4.22 NVG=ce3bf745eb2d2dbc14a50bf2446783f691ac4353 DR=dfbebc36e7a17a0f9511798c1bd77d96f0e74413 LUCIDE=1.96.0
RUN curl -sfL https://github.com/libsdl-org/SDL/releases/download/release-$SDL/SDL3-$SDL.tar.gz | tar xz && mv SDL3-$SDL SDL \
 && curl -sfL https://github.com/libsdl-org/SDL/releases/download/release-$SDL/SDL3-devel-$SDL-mingw.tar.gz | tar xz && mv SDL3-$SDL/x86_64-w64-mingw32 SDLwin \
 && curl -sfL https://github.com/memononen/nanovg/archive/$NVG.tar.gz | tar xz && mv nanovg-$NVG/src nvg && cp nanovg-$NVG/LICENSE.txt nvg/ \
 && curl -sfL https://github.com/mackron/dr_libs/archive/$DR.tar.gz | tar xz && mv dr_libs-$DR dr \
 && curl -sfL https://registry.npmjs.org/lucide-static/-/lucide-static-$LUCIDE.tgz | tar xz && mv package lucide \
 && curl -sfLo inter.zip https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip && unzip -q inter.zip -d inter
COPY nanovg.py icons.py /src/
RUN python3 nanovg.py nvg && ls lucide/font && head -c 300 lucide/font/info.json && python3 icons.py lucide/font/info.json 0.0 > icons.h && cat icons.h | head -5
RUN mkdir -p data/licences && cp inter/extras/ttf/Inter-Regular.ttf inter/extras/ttf/Inter-Medium.ttf inter/extras/ttf/Inter-SemiBold.ttf inter/extras/ttf/Inter-Bold.ttf data/ && cp lucide/font/lucide.ttf data/ \
 && cp inter/LICENSE.txt data/licences/Inter.txt && cp lucide/LICENSE data/licences/Lucide.txt && cp SDL/LICENSE.txt data/licences/SDL.txt && cp nvg/LICENSE.txt data/licences/NanoVG.txt && cp dr/README.md data/licences/dr_libs.txt

FROM ubuntu:22.04 AS linux
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends gcc g++ cmake ninja-build pkg-config libasound2-dev libpulse-dev libpipewire-0.3-dev libx11-dev libxext-dev libxrandr-dev libxcursor-dev libxi-dev libxfixes-dev libxss-dev libxtst-dev libwayland-dev libxkbcommon-dev wayland-protocols libegl1-mesa-dev libgl1-mesa-dev libgles2-mesa-dev libdbus-1-dev libudev-dev libdecor-0-dev >/dev/null
COPY --from=source /src /src
RUN cmake -S /src/SDL -B /sdl -G Ninja -DCMAKE_BUILD_TYPE=Release -DSDL_SHARED=OFF -DSDL_STATIC=ON -DSDL_TESTS=OFF -DSDL_EXAMPLES=OFF -DCMAKE_INSTALL_PREFIX=/opt/sdl >/tmp/c.log && cmake --build /sdl >/tmp/b.log && cmake --install /sdl >/dev/null
COPY shell.c gl.h build/engine.h build/linux/libengine.a build/linux/libapp.a /w/
WORKDIR /w
RUN mkdir -p /out && cc -std=gnu11 -O2 -g0 -DGL_GLEXT_PROTOTYPES=0 -I/src -I/src/nvg -I/src/dr -I/opt/sdl/include -o /out/fruit-band shell.c /src/nvg/nanovg.c libapp.a libengine.a /opt/sdl/lib/libSDL3.a -lGL -lasound -lm -ldl -lpthread -lrt -Wl,--gc-sections && ldd /out/fruit-band

FROM debian:trixie-slim AS windows
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends gcc-mingw-w64-ucrt64 g++-mingw-w64-ucrt64 llvm >/dev/null
COPY --from=source /src /src
COPY shell.c win.cpp gl.h fix.S engine.def app.rc fruit-band.ico app.manifest build/engine.h /w/
COPY build/win /w/win
WORKDIR /w
ENV X=x86_64-w64-mingw32ucrt
# Microsoft's linker gives these names their default by itself; here they are given by hand.
ENV NAMES="-Wl,--defsym=blood_restore_abnormal_exit=__blood_default_blood_restore_abnormal_exit,--defsym=blood_restore_abnormal_exit_async=__blood_default_blood_restore_abnormal_exit_async,--defsym=blood_rt_scope_unwind=__blood_default_blood_rt_scope_unwind,--defsym=__b2_stage_ids_ptr=__blood_default___b2_stage_ids_ptr"
RUN mkdir -p /out && $X-gcc -O2 -c fix.S -o fix.o && $X-gcc -shared $NAMES -static-libgcc -o /out/engine.dll engine.def win/engine/*.o fix.o -lsynchronization -lbcrypt -lws2_32 -Wl,--exclude-all-symbols && $X-dlltool -d engine.def -l libengine.a \
 && $X-windres app.rc app.o && $X-g++ -O2 -c win.cpp -o win.o && $X-gcc -std=gnu11 -O2 -I/src -I/src/nvg -I/src/dr -I/src/SDLwin/include -c shell.c && $X-gcc -O2 -I/src/nvg -c /src/nvg/nanovg.c \
 && $X-g++ -mwindows -static $NAMES -o "/out/Fruit Band.exe" shell.o nanovg.o win.o app.o fix.o win/app/*.o libengine.a -L/src/SDLwin/lib -lSDL3.dll -lopengl32 -lwinmm -lws2_32 -lsynchronization -lbcrypt -lmfplat -lmfreadwrite -lmfuuid -lole32 -luuid -lshell32 -lpsapi -Wl,--exclude-all-symbols \
 && cp /src/SDLwin/bin/SDL3.dll /out/ && llvm-objdump -p "/out/Fruit Band.exe" | grep "DLL Name"

FROM scratch
COPY --from=linux /out /linux
COPY --from=windows /out /windows
COPY --from=source /src/data /data
COPY --from=source /src/icons.h /
