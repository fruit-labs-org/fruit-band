// Pictures for Windows and Linux: every SVG as a PNG. art FOLDER_OF_SVG OUT SIZE
#import <AppKit/AppKit.h>
int main(int c, char **v) { @autoreleasepool { NSString *in = @(v[1]), *out = @(v[2]); int z = atoi(v[3]);
    BOOL dir = NO; [NSFileManager.defaultManager fileExistsAtPath:in isDirectory:&dir];
    for (NSString *f in dir ? [NSFileManager.defaultManager contentsOfDirectoryAtPath:in error:nil] : @[in]) { if (![f hasSuffix:@".svg"]) continue;
        NSImage *m = [[NSImage alloc] initWithContentsOfFile:dir ? [in stringByAppendingPathComponent:f] : f]; NSBitmapImageRep *b = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:z pixelsHigh:z bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
        [NSGraphicsContext saveGraphicsState]; NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:b]; [m drawInRect:NSMakeRect(0, 0, z, z)]; [NSGraphicsContext restoreGraphicsState];
        [[b representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:dir ? [out stringByAppendingPathComponent:[[f stringByDeletingPathExtension] stringByAppendingPathExtension:@"png"]] : out atomically:YES]; } } return 0; }
