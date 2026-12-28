-- Cadastro de lead no estilo Pipedrive e fim (hora final) da atividade.
ALTER TABLE "Deal" ADD COLUMN "probability" INTEGER;
ALTER TABLE "Deal" ADD COLUMN "expectedCloseAt" TIMESTAMP(3);
ALTER TABLE "Deal" ADD COLUMN "telefones" JSONB;
ALTER TABLE "Deal" ADD COLUMN "emails" JSONB;
ALTER TABLE "Activity" ADD COLUMN "endAt" TIMESTAMP(3);
