-- Chat: a video message (kind 'video') was missing from 0049's check, so sending a video failed. Additive fix.
ALTER TABLE "chat_messages" DROP CONSTRAINT "chat_messages_kind_chk";--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_kind_chk" CHECK ("chat_messages"."kind" in ('text', 'image', 'file', 'voice', 'video', 'video_note', 'system'));