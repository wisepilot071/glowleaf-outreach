-- Stepped negotiation: how many intermediate counter-offers (between the current
-- offer and the approved maximum) have been made for an invitation. At most two
-- before the one maximum offer.
alter table invitations add column if not exists step_offers_used integer not null default 0;
alter table invitations drop constraint if exists invitations_step_offers_used_check;
alter table invitations add constraint invitations_step_offers_used_check check (step_offers_used between 0 and 2);
