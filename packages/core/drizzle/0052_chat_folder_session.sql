-- The private folder opens on the device (sign-in session) where its password was typed, not on every device of the person.
ALTER TABLE "chat_unlocks" ADD COLUMN "unlocked_session" text;