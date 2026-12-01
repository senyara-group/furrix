-- Historique privé, réservé à l'exploitation autorisée. Ni bail ni preuve Stripe exposés.
begin read only;
select id,attempt_id,operator_id,state,outcome,created_at,finished_at
from public.sitting_payment_resolutions
order by created_at desc,id desc limit 50;
rollback;
