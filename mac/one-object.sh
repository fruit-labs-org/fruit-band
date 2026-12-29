#!/bin/sh
# Stands in for clang in the Intel build. Blood makes static libraries for Apple silicon only, so its last step for a shared
# library is turned into one object file ($ONE), with every name private except the exported ones. All other calls pass through.
case " $* " in *" -dynamiclib "*) ;; *) exec /usr/bin/clang "$@";; esac
rsp=; names=; alias=; before=
for a in "$@"; do
    case "$a" in @*) rsp=$a;; -Wl,-alias,*) alias="$alias $a";; esac
    [ "$before" != -exported_symbols_list ] || [ "$a" = -Xlinker ] || names=$a
    [ "$a" = -Xlinker ] || before=$a
done
[ -n "$rsp" ] && [ -n "$names" ] || { echo "one-object.sh: Blood links in a new way, look at: $*" >&2; exit 1; }
/usr/bin/clang -r -nostdlib --target=x86_64-apple-macosx15.0 -flto=thin -O3 -Wl,-mllvm,-mcpu=x86-64-v3 "$rsp" -Wl,-exported_symbols_list,"$names" $alias -o "$ONE" || exit 1
exit 1 # the shared library itself is not wanted
