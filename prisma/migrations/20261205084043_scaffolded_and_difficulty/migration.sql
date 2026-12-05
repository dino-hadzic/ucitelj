/*
  Warnings:

  - You are about to drop the column `askedAfterExplanation` on the `Question` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Assessment" ADD COLUMN     "difficulty" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "Question" DROP COLUMN "askedAfterExplanation",
ADD COLUMN     "scaffolded" BOOLEAN NOT NULL DEFAULT false;
