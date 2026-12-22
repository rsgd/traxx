-- Beispieldaten für die lokale Entwicklung und die Vorschau (nie gegen die Live-Datenbank)

DELETE FROM entries;
DELETE FROM tasks;
DELETE FROM people;

INSERT INTO people (id, name, color) VALUES
  ('hans', 'Hans', 4),
  ('gerda', 'Gerda', 7);

INSERT INTO tasks (id, person_id, title, icon, color, kind, options, per_day, cooldown_min, timer_sec, by_admin, sort) VALUES
  ('hans-trinken', 'hans', 'Trinken', 'drop', 'cyan', 'choice', '["Ein Schluck","Halbes Glas","Ganzes Glas","Mehr"]', 0, 5, 0, 0, 1),
  ('hans-toilette', 'hans', 'Toilette', 'toilette', 'violett', 'choice', '["Klein","Groß"]', 0, 15, 0, 0, 2),
  ('hans-zaehne', 'hans', 'Zähne putzen', 'zahn', 'mint', 'timer', '[]', 2, 60, 120, 0, 3),
  ('hans-windel', 'hans', 'Windel', 'baby', 'gelb', 'choice', '["Trocken","Nass"]', 1, 0, 0, 1, 4),
  ('gerda-tablette', 'gerda', 'Tablette', 'pille', 'magenta', 'tap', '[]', 1, 0, 0, 0, 1),
  ('gerda-zaehne', 'gerda', 'Zähne putzen', 'zahn', 'mint', 'timer', '[]', 2, 60, 120, 0, 2);
