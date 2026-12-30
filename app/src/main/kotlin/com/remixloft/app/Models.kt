package com.remixloft.app

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonPrimitive

/** The server sends yes/no as true, 1, 0 or null depending on the query. */
object Flag : KSerializer<Boolean> {
    override val descriptor = PrimitiveSerialDescriptor("Flag", PrimitiveKind.BOOLEAN)
    override fun deserialize(decoder: Decoder): Boolean = ((decoder as JsonDecoder).decodeJsonElement() as? JsonPrimitive)?.content.let { it == "true" || (it?.toDoubleOrNull() ?: 0.0) > 0 }
    override fun serialize(encoder: Encoder, value: Boolean) = encoder.encodeBoolean(value)
}

@Serializable data class Me(
    val id: String, val username: String, val display_name: String, val avatar_id: String? = null, val bytes: Long = 0, val bio: String = "", val tip_url: String = "",
    val unread: Int = 0, val unread_messages: Int = 0, @Serializable(Flag::class) val admin: Boolean = false, @Serializable(Flag::class) val advanced: Boolean = false, val email: String = "", @Serializable(Flag::class) val email_ok: Boolean = false,
)
@Serializable data class MeBox(val user: Me? = null)
@Serializable data class Person(val id: String, val username: String, val display_name: String, val avatar_id: String? = null, val followers: Int = 0, @Serializable(Flag::class) val followed: Boolean = false)
@Serializable data class Post(
    val id: String, val title: String, val body: String = "", val genre: String = "", val audio_id: String, val cover_id: String? = null, val hue: Int = 0, val duration: Double = 0.0, val peaks: List<Float> = emptyList(),
    val bpm: Double? = null, val song_key: String? = null, val visibility: String = "public", val plays: Int = 0, val likes: Int = 0, val comments: Int = 0, val forks: Int = 0,
    val created_at: Long = 0, val parent_id: String? = null, @Serializable(Flag::class) val forkable: Boolean = false, val user_id: String = "", val username: String, val display_name: String, val avatar_id: String? = null,
    val group_slug: String? = null, val group_name: String? = null, val parent: String? = null, @Serializable(Flag::class) val liked: Boolean = false,
) {
    /** "title\u001Fauthor" from the server, split. */
    val parentTitle get() = parent?.substringBefore('\u001f')
    val parentBy get() = parent?.substringAfter('\u001f', "")?.ifEmpty { null }
}
@Serializable data class Page(val posts: List<Post> = emptyList(), val next: Int? = null)
@Serializable data class Comment(val id: String, val body: String, val at_sec: Double? = null, val created_at: Long, val user_id: String, val username: String, val display_name: String, val avatar_id: String? = null)
@Serializable data class Group(val id: String, val slug: String, val name: String, val about: String = "", val kind: String = "community", val members: Int = 0, @Serializable(Flag::class) val joined: Boolean = false, val owner_id: String? = null)
@Serializable data class Storage(val used: Long = 0, val cap: Long = 0, val locked: Boolean = false, val quota: Long = 0, val maxFile: Long = 0, val mine: Long = 0, val donateUrl: String = "", val contact: String = "")
@Serializable data class IdBox(val id: String)
@Serializable data class LikeBox(@Serializable(Flag::class) val liked: Boolean = false, val likes: Int = 0)
