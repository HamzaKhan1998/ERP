-- Email addresses become case-insensitive: stored in lower case, and the database refuses mixed case.
-- Stop with a clear message if two accounts differ only by letter case or spaces, since lowering
-- them would make them collide. Merge or rename one of them, then run the migration again.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "User" GROUP BY lower(btrim("email")) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Some users have email addresses that differ only in letter case. Rename or remove the duplicates, then run the migration again: SELECT lower(btrim(email)), array_agg(email) FROM "User" GROUP BY 1 HAVING count(*) > 1;';
  END IF;
END $$;

UPDATE "User" SET "email" = lower(btrim("email")) WHERE "email" <> lower(btrim("email"));

ALTER TABLE "User" ADD CONSTRAINT "User_email_lowercase" CHECK ("email" = lower(btrim("email")));

-- Forced password change for accounts whose password someone else chose, and sign-out of
-- other sessions when a password changes.
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "passwordChangedAt" TIMESTAMP(3);
