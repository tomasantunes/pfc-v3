-- Populate expense_tracker.class and expense_tracker.unit from expense_categories.
-- Divider (category_id 11) and Water Bill (category_id 32) are intentionally
-- left unchanged because no mapping was supplied for those categories.

START TRANSACTION;

CREATE TEMPORARY TABLE expense_class_unit_mapping (
    category_id INT(11) NOT NULL PRIMARY KEY,
    category_name VARCHAR(255) NOT NULL,
    expense_class VARCHAR(255) NOT NULL,
    expense_unit VARCHAR(255) NOT NULL
);

INSERT INTO expense_class_unit_mapping
    (category_id, category_name, expense_class, expense_unit)
VALUES
    (1,  'Coffee',                     'Eating Out', 'Coffee'),
    (2,  'Donation',                   'Charity',    'Donation'),
    (3,  'Books',                      'Retail',     'Item'),
    (4,  'Food & Drinks',              'Eating Out', 'Snack'),
    (5,  'Tobacco',                    'Tobacco',    'Package'),
    (6,  'Alcohol',                    'Eating Out', 'Drink'),
    (7,  'Groceries',                  'Groceries',  'Groceries Trip'),
    (8,  'Technology',                 'Retail',     'Gadget'),
    (9,  'Transport',                  'Transport',  'Uber Trip'),
    (10, 'Newspapers & Magazines',     'Retail',     'Item'),
    (12, 'Lunch',                      'Eating Out', 'Meal'),
    (13, 'Video-Games',                'Retail',     'Item'),
    (14, 'Toys',                       'Retail',     'Item'),
    (15, 'Apparel',                    'Retail',     'Item'),
    (16, 'Dinner',                     'Eating Out', 'Meal'),
    (17, 'Breakfast',                  'Eating Out', 'Snack'),
    (18, 'Logistics',                  'Services',   'Delivery'),
    (19, 'Clothes',                    'Retail',     'Item'),
    (20, 'Dessert',                    'Eating Out', 'Snack'),
    (21, 'Laundry',                    'Services',   'Laundry Trip'),
    (22, 'Retail',                     'Retail',     'Item'),
    (23, 'Drinks',                     'Eating Out', 'Drink'),
    (24, 'Food',                       'Eating Out', 'Snack'),
    (25, 'Stationery',                 'Retail',     'Item'),
    (26, 'Music',                      'Retail',     'Item'),
    (27, 'Gambling',                   'Gambling',   'Bet'),
    (28, 'Pharmacy',                   'Health',     'Package'),
    (29, 'Shoes',                      'Retail',     'Item'),
    (30, 'Technology Repair Services', 'Services',   'Repair Service'),
    (31, 'Furniture',                  'Retail',     'Item');

UPDATE expense_tracker AS et
INNER JOIN expense_categories AS ec
    ON ec.id = et.category_id
INNER JOIN expense_class_unit_mapping AS mapping
    ON mapping.category_id = ec.id
   AND mapping.category_name = ec.name
SET
    et.`class` = mapping.expense_class,
    et.unit = mapping.expense_unit;

-- Review categories that still have expense rows without a class or unit.
SELECT
    ec.id AS category_id,
    ec.name AS category_name,
    COUNT(*) AS expense_rows
FROM expense_tracker AS et
INNER JOIN expense_categories AS ec
    ON ec.id = et.category_id
WHERE et.`class` IS NULL
   OR TRIM(et.`class`) = ''
   OR et.unit IS NULL
   OR TRIM(et.unit) = ''
GROUP BY ec.id, ec.name
ORDER BY ec.id;

DROP TEMPORARY TABLE expense_class_unit_mapping;

COMMIT;
