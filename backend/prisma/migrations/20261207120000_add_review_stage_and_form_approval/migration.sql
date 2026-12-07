-- Reviewed By sign-off: documents wait for the reviewer before the approver.
ALTER TYPE "DocumentStatus" ADD VALUE 'PENDING_REVIEW' BEFORE 'PENDING_APPROVAL';

-- CreateEnum
CREATE TYPE "ApprovalStage" AS ENUM ('REVIEW', 'APPROVAL');

-- AlterTable: existing decisions were all final approvals.
ALTER TABLE "ApprovalDecision" ADD COLUMN "stage" "ApprovalStage" NOT NULL DEFAULT 'APPROVAL';

-- AlterTable: who submitted a form revision for approval, and when.
ALTER TABLE "FormVersionApproval" ADD COLUMN "submittedById" TEXT,
ADD COLUMN "submittedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "FormVersionApproval_submittedById_idx" ON "FormVersionApproval"("submittedById");

-- AddForeignKey
ALTER TABLE "FormVersionApproval" ADD CONSTRAINT "FormVersionApproval_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: who created a document, so they can keep editing their own draft.
ALTER TABLE "Document" ADD COLUMN "createdById" TEXT;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
