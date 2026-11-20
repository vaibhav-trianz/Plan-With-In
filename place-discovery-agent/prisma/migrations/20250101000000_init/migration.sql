-- CreateTable
CREATE TABLE "refinement_search" (
    "refinement_id" TEXT NOT NULL,
    "search_failed" BOOLEAN NOT NULL,
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refinement_search_pkey" PRIMARY KEY ("refinement_id")
);

-- CreateTable
CREATE TABLE "places_by_preference" (
    "refinement_id" TEXT NOT NULL,
    "preference" TEXT NOT NULL,
    "search_tag" TEXT NOT NULL,
    "reused" BOOLEAN NOT NULL,
    "no_places_found" BOOLEAN NOT NULL,
    "places" JSONB NOT NULL,

    CONSTRAINT "places_by_preference_pkey" PRIMARY KEY ("refinement_id","preference")
);

-- AddForeignKey
ALTER TABLE "places_by_preference" ADD CONSTRAINT "places_by_preference_refinement_id_fkey" FOREIGN KEY ("refinement_id") REFERENCES "refinement_search"("refinement_id") ON DELETE CASCADE ON UPDATE CASCADE;
