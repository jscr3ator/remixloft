package com.remixloft.app

import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/** Neutral greys everywhere, so the only colour comes from songs. [lit] marks what is selected or new; [rec] only means recording. */
data class Colors(val ground: Color, val panel: Color, val raise: Color, val hover: Color, val line: Color, val ink: Color, val mute: Color, val soft: Color, val solid: Color, val onSolid: Color, val lit: Color, val bad: Color, val rec: Color = Color(0xFFFF3B41), val liked: Color = Color(0xFFFF5A60), val dark: Boolean = true)
val Dark = Colors(Color(0xFF121211), Color(0xFF1A1A19), Color(0xFF262625), Color(0xFF333331), Color(0xFF2B2B29), Color(0xFFEEECE7), Color(0xFF9F9D96), Color(0xFFBDBAB3), Color(0xFFEEECE7), Color(0xFF141413), Color(0xFFF0C94B), Color(0xFFFF8A80))
val Light = Colors(Color(0xFFF6F5F2), Color(0xFFFFFFFF), Color(0xFFECEAE5), Color(0xFFDFDCD5), Color(0xFFDEDBD4), Color(0xFF1A1917), Color(0xFF66635C), Color(0xFF4A4741), Color(0xFF1A1917), Color.White, Color(0xFF7D5A00), Color(0xFFB3141C), liked = Color(0xFFC4161F), dark = false)
val LocalColors = staticCompositionLocalOf { Dark }
/** The current colours: `C.ink`, `C.panel`. */
val C: Colors @Composable get() = LocalColors.current

@OptIn(ExperimentalTextApi::class)
private fun family(width: Float) = FontFamily(listOf(400, 500, 560, 600, 650).map { Font(R.font.instrument_sans, FontWeight(it), variationSettings = FontVariation.Settings(FontVariation.weight(it), FontVariation.width(width))) })
private val normal = family(100f)
/** The narrow cut used for headings and typeset covers. */
val Narrow = family(80f)
val Narrowest = family(75f)

object T {
    val title = TextStyle(fontFamily = Narrow, fontWeight = FontWeight(600), fontSize = 30.sp, lineHeight = 32.sp, letterSpacing = (-0.01).em)
    val section = TextStyle(fontFamily = Narrow, fontWeight = FontWeight(600), fontSize = 21.sp, lineHeight = 25.sp)
    val strong = TextStyle(fontFamily = normal, fontWeight = FontWeight(560), fontSize = 15.sp, lineHeight = 20.sp)
    val body = TextStyle(fontFamily = normal, fontWeight = FontWeight(400), fontSize = 15.sp, lineHeight = 22.sp)
    val small = TextStyle(fontFamily = normal, fontWeight = FontWeight(400), fontSize = 13.sp, lineHeight = 18.sp)
    /** For times and counts: digits keep their width. */
    val mono = TextStyle(fontFamily = normal, fontWeight = FontWeight(450), fontSize = 13.sp, lineHeight = 18.sp, fontFeatureSettings = "tnum")
}

object Look { /** "", "dark" or "light". */ var theme by mutableStateOf("dark") }

@Composable
fun AppTheme(content: @Composable () -> Unit) {
    val dark = if (Look.theme == "") isSystemInDarkTheme() else Look.theme != "light"
    val c = if (dark) Dark else Light
    val m = (if (dark) darkColorScheme() else lightColorScheme()).copy(primary = c.solid, onPrimary = c.onSolid, background = c.ground, surface = c.ground, onSurface = c.ink, onBackground = c.ink, surfaceContainerLow = c.panel, surfaceContainer = c.panel, surfaceContainerHigh = c.raise, onSurfaceVariant = c.mute, outline = c.line, outlineVariant = c.line, error = c.bad)
    MaterialTheme(m) {
        CompositionLocalProvider(LocalColors provides c, LocalContentColor provides c.ink, LocalTextStyle provides T.body, LocalIndication provides ripple(),
            LocalTextSelectionColors provides TextSelectionColors(c.lit, c.lit.copy(alpha = 0.3f)), content = content)
    }
}
