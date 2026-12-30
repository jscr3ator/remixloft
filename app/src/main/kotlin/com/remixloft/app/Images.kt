package com.remixloft.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/** A picked photo as a JPEG no bigger than [side] pixels, small enough for the server's 1 MB limit. */
suspend fun shrink(ctx: Context, uri: Uri, side: Int): ByteArray = withContext(Dispatchers.IO) {
    val bmp = try { ImageDecoder.decodeBitmap(ImageDecoder.createSource(ctx.contentResolver, uri)) { d, info, _ ->
        d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val f = side.toFloat() / maxOf(info.size.width, info.size.height); if (f < 1) d.setTargetSize(maxOf(1, (info.size.width * f).toInt()), maxOf(1, (info.size.height * f).toInt()))
    } } catch (e: java.io.IOException) { throw ApiError("That image couldn't be opened.", 0) }
    var q = 88; var out: ByteArray
    do { out = ByteArrayOutputStream().also { bmp.compress(Bitmap.CompressFormat.JPEG, q, it) }.toByteArray(); q -= 14 } while (out.size > 1_000_000 && q > 30)
    out
}
