-- Record the provider's separate acknowledgement of the privacy notice.
ALTER TABLE vendor_contract_logs ADD COLUMN privacy_notice_acknowledged INTEGER NOT NULL DEFAULT 0 CHECK (privacy_notice_acknowledged IN (0,1));
ALTER TABLE vendor_contract_logs ADD COLUMN privacy_notice_version TEXT;
