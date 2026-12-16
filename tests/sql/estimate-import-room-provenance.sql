do $$
declare
 row_ok constant jsonb := '{"label":"Шпаклівка","unit":"м²","quantity":12,"roomLabel":"Кімната Б","roomSource":"Кімната: Кімната Б"}';
 bad jsonb;
begin
 perform sbuild_private.validate_estimate_import_rows(jsonb_build_array(row_ok));
 perform sbuild_private.validate_estimate_import_rows(jsonb_build_array(row_ok - 'roomLabel' - 'roomSource'));
 foreach bad in array array[
   row_ok - 'roomLabel',
   row_ok || '{"roomLabel":null}',
   row_ok || '{"roomLabel":"   "}',
   row_ok || '{"roomSource":"кімната\nінша"}',
   row_ok || '{"roomSource":12}',
   row_ok || '{"customerRate":15}',
   row_ok || jsonb_build_object('roomLabel',repeat('а',121))
 ] loop
   begin
     perform sbuild_private.validate_estimate_import_rows(jsonb_build_array(bad));
     raise exception 'Invalid room draft unexpectedly passed';
   exception when invalid_parameter_value then null; end;
 end loop;
end $$;
