# What Blood's Windows code expects from Microsoft's linker, under the names this one has.
    .text
    .globl __chkstk
__chkstk:
    jmp ___chkstk_ms
    .globl _setjmp
_setjmp:
    jmp __intrinsic_setjmp
    .data
    .globl _fltused
_fltused:
    .long 0x9875
