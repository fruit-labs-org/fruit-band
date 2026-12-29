// Draws the logo at the sizes a Mac icon needs: icon logo.svg out.iconset
#import <AppKit/AppKit.h>
int main(int argc, char **argv) { @autoreleasepool {
    NSImage *logo = [[NSImage alloc] initWithContentsOfFile:@(argv[1])];
    if (!logo) return 1;
    [NSFileManager.defaultManager createDirectoryAtPath:@(argv[2]) withIntermediateDirectories:YES attributes:nil error:nil];
    for (int size = 16; size <= 1024; size *= 2) {
        NSBitmapImageRep *b = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:size pixelsHigh:size bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
        NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:b];
        // Mac icons keep a margin of about a tenth.
        double m = size * 0.098;
        [logo drawInRect:NSMakeRect(m, m, size - 2 * m, size - 2 * m)];
        NSData *d = [b representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
        if (size <= 512) [d writeToFile:[NSString stringWithFormat:@"%s/icon_%dx%d.png", argv[2], size, size] atomically:YES];
        if (size >= 32) [d writeToFile:[NSString stringWithFormat:@"%s/icon_%dx%d@2x.png", argv[2], size / 2, size / 2] atomically:YES];
    }
} }
