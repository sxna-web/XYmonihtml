#!/usr/bin/env python3
"""Apply the minimal DEV-A2 compatibility patch to inherited socket reflection.

Android's hidden Socket/FileDescriptor methods must remain available when used,
but eagerly resolving them at Kotlin file initialization breaks JVM unit tests
before any socket operation is attempted. Lazy delegates preserve Android
runtime behavior and defer reflection until the properties are actually read.
"""
from pathlib import Path
import sys

target = Path(sys.argv[1])
source = target.read_text()
replacements = {
    'private val socketGetFileDescriptor = Socket::class.java.getDeclaredMethod("getFileDescriptor\\$")':
        'private val socketGetFileDescriptor by lazy { Socket::class.java.getDeclaredMethod("getFileDescriptor\\$") }',
    'private val getInt = FileDescriptor::class.java.getDeclaredMethod("getInt\\$")':
        'private val getInt by lazy { FileDescriptor::class.java.getDeclaredMethod("getInt\\$") }',
}
for old, new in replacements.items():
    if source.count(old) != 1:
        raise SystemExit(f"Expected exactly one inherited declaration: {old}")
    source = source.replace(old, new, 1)
target.write_text(source)
print("Deferred Android-only socket reflection until actual property access.")
