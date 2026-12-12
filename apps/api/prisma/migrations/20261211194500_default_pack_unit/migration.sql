ALTER TABLE "product_units"
ADD COLUMN "is_default_pack" BOOLEAN NOT NULL DEFAULT FALSE;

WITH ranked_pack_units AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "product_id"
      ORDER BY "conversion_factor" DESC, "unit_id" ASC
    ) AS pack_rank
  FROM "product_units"
  -- Keep the former base-unit default when every alternate unit is smaller than one base unit.
  WHERE "is_base" = FALSE
    AND "conversion_factor" >= 1
)
UPDATE "product_units" AS product_unit
SET "is_default_pack" = TRUE
FROM ranked_pack_units
WHERE product_unit."id" = ranked_pack_units."id"
  AND ranked_pack_units.pack_rank = 1;
