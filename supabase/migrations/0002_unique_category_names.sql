-- Category names are unique per user, ignoring case and surrounding spaces
-- ("Spiritual" = "spiritual" = " SPIRITUAL "). Deleted (archived) categories count too,
-- so re-adding a deleted name restores the old category instead of splitting its history.
--
-- If this fails with "could not create unique index", you already have two categories whose
-- names differ only in case; rename one of them in Setup and run this again.

create unique index if not exists categories_user_name_uq
  on daybook.categories (user_id, lower(btrim(name)));
