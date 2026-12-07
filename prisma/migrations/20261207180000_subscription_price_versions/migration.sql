ALTER TABLE `subscriptionplanprice`
 ADD COLUMN `version` INT NOT NULL DEFAULT 1,
 ADD UNIQUE INDEX `subscription_price_version_uq` (`planId`,`billingInterval`,`currency`,`version`);
ALTER TABLE `subscriptionplanprice`
 DROP INDEX `subscriptionplanprice_planId_billingInterval_currency_key`;
