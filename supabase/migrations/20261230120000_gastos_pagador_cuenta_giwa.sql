-- Gastos (30/12/2026): «Quién pagó» es un socio o la Cuenta GIWA, siempre elegido a mano.
--   · gastos_internos.pagador vacío = Cuenta GIWA. La app manda 'giwa'.
--   · guardar_gasto ya no completa el pagador con quien carga: sin pagador, avisa.
--     Si el pedido no trae la clave 'pagador' al editar, queda el que estaba.
--   · Sin «Prorratear» en el formulario: al editar se conserva el valor guardado.
do $mig$
declare
  o text := pg_get_functiondef('crm_giwa.guardar_gasto(jsonb)'::regprocedure);
  viejo_pag text := $a$coalesce(nullif(crm_giwa.norm_mail(p ->> 'pagador'), ''), nullif(crm_giwa.mi_mail(), ''))$a$;
  viejo_pro text := $a$coalesce((p ->> 'prorratear')::boolean, false)$a$;
  viejo_dec text := $a$v_proy text; v_pro boolean;$a$;
  viejo_sel text := $a$select * into viejo from crm_giwa.gastos_internos where id = gid;$a$;
  n text;
begin
  if (length(o) - length(replace(o, viejo_pag, ''))) / length(viejo_pag) <> 2
     or strpos(o, viejo_pro) = 0 or strpos(o, viejo_dec) = 0 or strpos(o, viejo_sel) = 0 then
    raise exception 'guardar_gasto no es la versión esperada'; end if;
  n := replace(o, viejo_pag, 'v_pagador');
  n := replace(n, viejo_pro, $b$coalesce((p ->> 'prorratear')::boolean, viejo.prorratear, false)$b$);
  n := replace(n, viejo_dec, $b$v_proy text; v_pro boolean; v_pagador text;$b$);
  n := replace(n, viejo_sel, viejo_sel || $b$
  -- Quién pagó: un socio o 'giwa' (Cuenta GIWA, se guarda vacío)
  if viejo.id is not null and not (p ? 'pagador') then v_pagador := viejo.pagador;
  elsif lower(btrim(coalesce(p ->> 'pagador', ''))) = 'giwa' then v_pagador := null;
  else
    v_pagador := nullif(crm_giwa.norm_mail(p ->> 'pagador'), '');
    if v_pagador is null then raise exception 'Elegí quién pagó el gasto'; end if;
  end if;$b$);
  execute n;
end $mig$;
comment on column crm_giwa.gastos_internos.pagador is 'Socio que pagó; vacío = Cuenta GIWA';
