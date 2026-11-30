-- A key the dashboard sends with each new order, so a repeated request cannot create it twice.
alter table orders add column client_key uuid;
create unique index orders_client_key on orders (merchant_id, client_key) where client_key is not null;
