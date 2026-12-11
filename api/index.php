<?php
declare(strict_types=1);
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

function fail(string $message, int $status = 400): void {
    http_response_code($status);
    echo json_encode(['success' => false, 'message' => $message]);
    exit;
}

function appImageUrl(string $image): string {
    if ($image === '' || str_starts_with($image, 'http://') || str_starts_with($image, 'https://')) {
        return $image;
    }
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $path = str_starts_with($image, '/Cuisines/') ? $image : '/Cuisines/' . ltrim($image, '/');
    return $scheme . '://' . $host . $path;
}

function ensureUserColumns(PDO $db): void {
    $columns = [
        'status' => "ALTER TABLE users ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'active'",
        'restaurant_id' => 'ALTER TABLE users ADD COLUMN restaurant_id INT UNSIGNED NULL',
        'staff_role' => 'ALTER TABLE users ADD COLUMN staff_role VARCHAR(50) NULL',
        'avatar' => 'ALTER TABLE users ADD COLUMN avatar VARCHAR(500) NULL',
    ];
    $existing = $db->query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users'")
        ->fetchAll(PDO::FETCH_COLUMN);
    foreach ($columns as $column => $sql) {
        if (!in_array($column, $existing, true)) $db->exec($sql);
    }
}

function ensureMenuColumns(PDO $db): void {
    $columns = [
        'price_label' => "ALTER TABLE menu_items ADD COLUMN price_label VARCHAR(50) NULL",
        'image_source_url' => 'ALTER TABLE menu_items ADD COLUMN image_source_url TEXT NULL',
    ];
    $existing = $db->query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='menu_items'")
        ->fetchAll(PDO::FETCH_COLUMN);
    foreach ($columns as $column => $sql) {
        if (!in_array($column, $existing, true)) $db->exec($sql);
    }
}

function ensureOrderLocationColumns(PDO $db): void {
    $columns = [
        'customer_latitude' => 'ALTER TABLE orders ADD COLUMN customer_latitude DECIMAL(10,7) NULL',
        'customer_longitude' => 'ALTER TABLE orders ADD COLUMN customer_longitude DECIMAL(10,7) NULL',
        'customer_location_updated_at' => 'ALTER TABLE orders ADD COLUMN customer_location_updated_at TIMESTAMP NULL',
    ];
    $existing = $db->query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='orders'")
        ->fetchAll(PDO::FETCH_COLUMN);
    foreach ($columns as $column => $sql) {
        if (!in_array($column, $existing, true)) $db->exec($sql);
    }
}

function ensureOrderPaymentColumns(PDO $db): void {
    $columns = [
        'payment_status' => "ALTER TABLE orders ADD COLUMN payment_status VARCHAR(20) NOT NULL DEFAULT 'unverified'",
        'payment_updated_at' => 'ALTER TABLE orders ADD COLUMN payment_updated_at TIMESTAMP NULL',
    ];
    $existing = $db->query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='orders'")
        ->fetchAll(PDO::FETCH_COLUMN);
    foreach ($columns as $column => $sql) {
        if (!in_array($column, $existing, true)) $db->exec($sql);
    }
}

function createUserSession(PDO $db, int $userId): string {
    $token = bin2hex(random_bytes(32));
    $statement = $db->prepare('INSERT INTO user_sessions (user_id,token_hash,expires_at) VALUES (?,?,DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 30 DAY))');
    $statement->execute([$userId, hash('sha256', $token)]);
    return $token;
}

function requireAuthenticatedUser(PDO $db): array {
    $authorization = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
    if ($authorization === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $name => $value) {
            if (strtolower((string)$name) === 'authorization') {
                $authorization = (string)$value;
                break;
            }
        }
    }
    if (!preg_match('/^Bearer\s+([a-f0-9]{64})$/i', trim($authorization), $matches)) {
        fail('Sign-in required', 401);
    }

    $statement = $db->prepare("SELECT u.id,u.role FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>CURRENT_TIMESTAMP AND u.status='active'");
    $statement->execute([hash('sha256', $matches[1])]);
    $user = $statement->fetch(PDO::FETCH_ASSOC);
    if (!$user) fail('An active account is required', 403);
    return $user;
}

function requireOwnerAccount(PDO $db): array {
    $user = requireAuthenticatedUser($db);
    if ((string)$user['role'] !== 'owner') fail('An active owner account is required', 403);
    return $user;
}

function requireAdminAccount(PDO $db): array {
    $user = requireAuthenticatedUser($db);
    if ((string)$user['role'] !== 'admin') fail('An active admin account is required', 403);
    return $user;
}

require_once __DIR__ . '/config.php';

$db = new PDO(
    'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=' . DB_CHARSET,
    DB_USER,
    DB_PASSWORD,
    [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]
);

$db->exec('CREATE TABLE IF NOT EXISTS users (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 name VARCHAR(191) NOT NULL,
 email VARCHAR(191) NOT NULL UNIQUE,
 password VARCHAR(255) NOT NULL,
 role VARCHAR(50) NOT NULL DEFAULT "customer",
 phone VARCHAR(50) NULL
) ENGINE=InnoDB');
$db->exec('CREATE TABLE IF NOT EXISTS user_sessions (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 user_id INT UNSIGNED NOT NULL,
 token_hash CHAR(64) NOT NULL UNIQUE,
 expires_at TIMESTAMP NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_user_sessions_user_id (user_id),
 CONSTRAINT fk_user_session_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB');
$db->exec('CREATE TABLE IF NOT EXISTS restaurants (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 owner_id INT UNSIGNED NULL,
 name VARCHAR(191) NOT NULL,
 cuisine VARCHAR(100) NOT NULL,
 rating DECIMAL(3,1) NOT NULL DEFAULT 0,
 delivery_fee INT UNSIGNED NOT NULL DEFAULT 0,
 delivery_time VARCHAR(50) NULL,
 distance VARCHAR(50) NULL,
 image TEXT NULL,
 description TEXT NULL,
 open TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB');
$db->exec('CREATE TABLE IF NOT EXISTS menu_items (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 restaurant_id INT UNSIGNED NOT NULL,
 name VARCHAR(191) NOT NULL,
 description TEXT NULL,
 price INT UNSIGNED NOT NULL,
 image TEXT NULL,
 category VARCHAR(100) NULL,
 dietary VARCHAR(100) NULL,
 sold_out TINYINT(1) NOT NULL DEFAULT 0,
 INDEX idx_menu_items_restaurant_id (restaurant_id),
 CONSTRAINT fk_menu_restaurant FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB');
$db->exec('CREATE TABLE IF NOT EXISTS orders (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 user_id INT UNSIGNED NULL,
 restaurant_id INT UNSIGNED NOT NULL,
 items JSON NOT NULL,
 total INT UNSIGNED NOT NULL,
 status VARCHAR(50) NOT NULL DEFAULT "received",
 payment_status VARCHAR(20) NOT NULL DEFAULT "unpaid",
 payment_updated_at TIMESTAMP NULL,
 order_type VARCHAR(50) NOT NULL DEFAULT "delivery",
 payment_method VARCHAR(50) NOT NULL DEFAULT "cash",
 address TEXT NULL,
 phone VARCHAR(50) NULL,
 instructions TEXT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_orders_user_id (user_id),
 INDEX idx_orders_restaurant_id (restaurant_id),
 CONSTRAINT fk_order_restaurant FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
) ENGINE=InnoDB');
$db->exec('CREATE TABLE IF NOT EXISTS favorites (
 user_id INT UNSIGNED NOT NULL,
 restaurant_id INT UNSIGNED NOT NULL,
 PRIMARY KEY (user_id, restaurant_id),
 CONSTRAINT fk_favorite_restaurant FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB');
$db->exec('CREATE TABLE IF NOT EXISTS reviews (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 user_id INT UNSIGNED NULL,
 restaurant_id INT UNSIGNED NOT NULL,
 rating TINYINT UNSIGNED NOT NULL,
 comment TEXT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_review_restaurant FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB');
$db->exec('CREATE TABLE IF NOT EXISTS order_items (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 order_id INT UNSIGNED NOT NULL,
 menu_item_id INT UNSIGNED NULL,
 name VARCHAR(191) NOT NULL,
 unit_price INT UNSIGNED NOT NULL,
 quantity INT UNSIGNED NOT NULL,
 subtotal INT UNSIGNED NOT NULL,
 INDEX idx_order_items_order_id (order_id),
 CONSTRAINT fk_order_item_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
 CONSTRAINT fk_order_item_menu FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL
) ENGINE=InnoDB');
ensureUserColumns($db);
ensureMenuColumns($db);
ensureOrderLocationColumns($db);
ensureOrderPaymentColumns($db);
$db->exec("UPDATE users SET status='active' WHERE role='owner' AND status='pending'");
$db->exec("ALTER TABLE users MODIFY COLUMN status VARCHAR(20) NOT NULL DEFAULT 'active'");
$db->exec("CREATE TABLE IF NOT EXISTS rider_profiles (
 user_id INT UNSIGNED NOT NULL PRIMARY KEY,
 vehicle_type VARCHAR(50) NULL,
 vehicle_plate VARCHAR(50) NULL,
 availability VARCHAR(20) NOT NULL DEFAULT 'offline',
 total_earnings INT UNSIGNED NOT NULL DEFAULT 0,
 CONSTRAINT fk_rider_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB");
$db->exec("CREATE TABLE IF NOT EXISTS restaurant_staff (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 user_id INT UNSIGNED NOT NULL,
 restaurant_id INT UNSIGNED NOT NULL,
 staff_role VARCHAR(50) NOT NULL,
 UNIQUE KEY unique_staff (user_id, restaurant_id),
 CONSTRAINT fk_staff_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
 CONSTRAINT fk_staff_restaurant FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB");

$count = (int) $db->query('SELECT COUNT(*) FROM restaurants')->fetchColumn();
if ($count === 0) {
    $seed = [
        ['Gulu Kitchen','Gulu',4.8,3000,'25-35 min','Gulu','https://images.unsplash.com/photo-1547592180-85f173990554','Gulu dishes and local favourites',[
            ['Katogo','Plantain, beef and rich sauce',18000,'Breakfast','Halal'],
            ['Rolex','Egg chapati wrap',8000,'Fast food','Vegetarian'],
            ['Chicken Kuku','Chargrilled chicken and fries',24000,'Main','Halal']
        ]],
        ['Pasta Point','Italian',4.6,2500,'20-30 min','2.4 km','https://images.unsplash.com/photo-1473093295043-cdd812d0e601','Fresh pasta and wood-fired pizza',[
            ['Margherita','Tomato, mozzarella and basil',22000,'Pizza','Vegetarian'],
            ['Beef Lasagne','Layered pasta and house sauce',28000,'Main',''],
            ['Tiramisu','Classic Italian dessert',12000,'Dessert','Vegetarian']
        ]],
        ['Spice Garden','Indian',4.7,3500,'30-40 min','3.1 km','https://images.unsplash.com/photo-1585937421612-70a008356fbe','Authentic curries and biryanis',[
            ['Chicken Curry','Spicy house curry',26000,'Main','Halal'],
            ['Veg Biryani','Saffron rice and vegetables',22000,'Rice','Vegetarian'],
            ['Masala Dosa','Crispy dosa and potato',16000,'Breakfast','Vegetarian']
        ]]
    ];
    $ri = $db->prepare('INSERT INTO restaurants (name,cuisine,rating,delivery_fee,delivery_time,distance,image,description) VALUES (?,?,?,?,?,?,?,?)');
    $mi = $db->prepare('INSERT INTO menu_items (restaurant_id,name,description,price,image,category,dietary) VALUES (?,?,?,?,?,?,?)');
    foreach ($seed as $s) {
        $ri->execute([$s[0],$s[1],$s[2],$s[3],$s[4],$s[5],$s[6],$s[7]]);
        $rid = (int)$db->lastInsertId();
        foreach ($s[8] as $i => $item) {
            $image = 'https://images.unsplash.com/photo-' . ($i === 0 ? '1547592180-85f173990554' : ($i === 1 ? '1565299624946-b28f40a0ae38' : '1565958011703-44f9829ba187'));
            $mi->execute([$rid,$item[0],$item[1],$item[2],$image,$item[3],$item[4]]);
        }
    }
}

function upsertMenuItems(PDO $db, int $restaurantId, array $dishes, array $aliases = []): void {
    $exists = $db->prepare('SELECT id FROM menu_items WHERE restaurant_id=? AND name=? LIMIT 1');
    $update = $db->prepare('UPDATE menu_items SET name=?,description=?,price=?,price_label=?,image=?,category=?,dietary=?,image_source_url=? WHERE id=?');
    $insert = $db->prepare('INSERT INTO menu_items (restaurant_id,name,description,price,price_label,image,category,dietary,image_source_url) VALUES (?,?,?,?,?,?,?,?,?)');
    foreach ($dishes as $dish) {
        $exists->execute([$restaurantId, $dish[0]]);
        $existingId = $exists->fetchColumn();
        if (!$existingId) {
            foreach ($aliases[$dish[0]] ?? [] as $alias) {
                $exists->execute([$restaurantId, $alias]);
                $existingId = $exists->fetchColumn();
                if ($existingId) break;
            }
        }
        if ($existingId) {
            $update->execute([$dish[0], $dish[1], $dish[2], $dish[3], $dish[6], $dish[4], $dish[5], $dish[7], $existingId]);
        } else {
            $insert->execute([$restaurantId, $dish[0], $dish[1], $dish[2], $dish[3], $dish[6], $dish[4], $dish[5], $dish[7]]);
        }
    }
}

function seedGuluMenu(PDO $db): void {
    $restaurantSql = $db->prepare("SELECT id FROM restaurants WHERE LOWER(name) IN ('gulu kitchen', 'gulu local kitchen') ORDER BY id LIMIT 1");
    $restaurantSql->execute();
    $restaurantId = (int)($restaurantSql->fetchColumn() ?: 0);

    if ($restaurantId === 0) {
        $restaurantInsert = $db->prepare('INSERT INTO restaurants (name,cuisine,rating,delivery_fee,delivery_time,distance,image,description) VALUES (?,?,?,?,?,?,?,?)');
        $restaurantInsert->execute([
            'Gulu Kitchen',
            'Ugandan',
            4.8,
            2500,
            '25-35 min',
            'Gulu',
            'https://images.unsplash.com/photo-1547592180-85f173990554',
            'Local Acholi dishes, Ugandan staples, fast food and sharing platters',
        ]);
        $restaurantId = (int)$db->lastInsertId();
    }

    $dishes = [
        ['Katogo', 'Breakfast pottage of fresh matooke or cassava simmered with beans, beef, offals, or groundnut sauce.', 5000, '5,000 UGX', 'Local & Traditional', '', 'https://images.unsplash.com/photo-1547592180-85f173990554', 'https://commons.wikimedia.org/wiki/File:Katogo_breakfast_in_UGANDA_uGANDAN_FOOD.jpg'],
        ['Malakwang', 'Traditional Acholi tangy greens cooked in groundnut (peanut) paste, served with sweet potatoes or kwon kal (millet bread).', 7000, '6,000 - 8,000 UGX', 'Local & Traditional', 'Vegetarian', 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd', 'https://amunafoods.com/malakwang/'],
        ['Boo / Akeyo / Otigo (Okra)', 'Northern Ugandan leafy greens (cowpea leaves, spider plant, or okra) pasted with groundnuts and served with kwon, posho, or sweet potatoes.', 7000, '6,000 - 8,000 UGX', 'Local & Traditional', 'Vegetarian', 'https://images.unsplash.com/photo-1540420773420-3366772f4999', 'https://roru-site-full.vercel.app/en/recipes/ug-010.html'],
        ['Beans & Posho / Matooke', 'Everyday student staple; stewed beans served with posho, matooke, rice, or kalo.', 4500, '3,000 - 6,000 UGX', 'Local & Traditional', 'Vegetarian', 'https://images.unsplash.com/photo-1515543904379-3d757afe72e4', 'https://www.tiktok.com/@cook.and.bake.wit/video/7500164653008440631'],
        ['Mulokonyi (Cow Hooves)', 'Slow-cooked cow leg/hooves stew served with matooke, rice, posho, or kalo.', 8000, '8,000 UGX', 'Local & Traditional', '', 'https://images.unsplash.com/photo-1547592180-85f173990554', 'https://www.tiktok.com/@cook.and.bake.wit/video/7509435599728692536'],
        ['Offals (Byenda)', 'Stewed tripe/offals paired with matooke, rice, posho, or kalo.', 8000, '8,000 UGX', 'Local & Traditional', '', 'https://images.unsplash.com/photo-1547592180-85f173990554', 'https://www.tiktok.com/@cook.and.bake.wit/video/7509435599728692536'],
        ['Beef Stew / Pasted Beef', 'Boiled or pasted beef served with all local foods (matooke, rice, posho, sweet potatoes).', 9000, '8,000 - 10,000 UGX', 'Local & Traditional', '', 'https://images.unsplash.com/photo-1547592180-85f173990554', 'https://www.tiktok.com/@cook.and.bake.wit/video/7500164653008440631'],
        ['Goats Meat (Boiled / Fried / Pasted)', 'Tender goat meat with or without offals, served with matooke, rice, posho, or kalo.', 10000, '10,000 UGX', 'Local & Traditional', '', 'https://images.unsplash.com/photo-1547592180-85f173990554', 'https://www.tiktok.com/@marie_o256/video/7488360153222253879'],
        ['Fresh Fish / Fish in G-Nuts', 'Whole or filleted tilapia/Nile perch boiled, fried, or in groundnut sauce with local staples.', 11000, '10,000 - 12,000 UGX', 'Local & Traditional', '', 'https://images.unsplash.com/photo-1544943910-4c1dc44aab44', 'https://www.tiktok.com/@cook.and.bake.wit/video/7522039509928725816'],
        ['Local Chicken (Boiled / Stew)', 'Traditional free-range chicken stew served with matooke, rice, posho, yams, or kalo.', 12000, '12,000 UGX', 'Local & Traditional', '', 'https://images.unsplash.com/photo-1532550907401-a500c9a57435', 'https://www.tiktok.com/@cook.and.bake.wit/video/7483956699091537157'],
        ['Ugandan Rolex', 'Street-food classic made of a vegetable egg omelette rolled inside a warm chapati.', 3000, '2,000 - 4,000 UGX', 'Fast Food & Combos', '', 'https://images.unsplash.com/photo-1550317138-10000687a72b', 'https://www.tasteatlas.com/rolex'],
        ['Pork with Chips / Cassava', 'Pan-fried or roasted pork pieces served with fried chips, cassava, and kachumbali.', 7000, '4,000 - 10,000 UGX', 'Fast Food & Combos', '', 'https://images.unsplash.com/photo-1544025162-d76694265947', 'https://www.tiktok.com/@rahimfoods/video/7594057688368024854'],
        ['Omelette Combo', 'Omelette served alongside avocado, salad, chips, brown rice, and chapati.', 6000, '6,000 UGX', 'Fast Food & Combos', 'Vegetarian', 'https://images.unsplash.com/photo-1525351484163-7529414344d8', 'https://www.tasteofhome.com/recipes/east-african-rolex-rolled-eggs/'],
        ['Chicken Combo', 'Fried/roasted chicken piece paired with chips, brown rice, chapati, avocado, and salad.', 7000, '7,000 UGX', 'Fast Food & Combos', '', 'https://images.unsplash.com/photo-1532550907401-a500c9a57435', 'https://www.tiktok.com/@cook.and.bake.wit/video/7506842391819619640'],
        ['Pilau with Kachumbali', 'Spiced East African rice cooked with beef/chicken, served with fresh tomato-onion salad.', 9000, '8,000 - 10,000 UGX', 'Fast Food & Combos', '', 'https://images.unsplash.com/photo-1512058564366-18510be2db19', 'https://www.tiktok.com/@rahimfoods/video/7594057688368024854'],
        ['Vegetable Pulao', 'Spiced aromatic rice tossed with mixed vegetables (available at Gulu cafes/restaurants).', 12000, '12,000 UGX', 'Fast Food & Combos', 'Vegetarian', 'https://images.unsplash.com/photo-1512058564366-18510be2db19', 'https://www.orchidcafeug.com/'],
        ['Chicken & Chips with Coleslaw', 'Oven-roasted or deep-fried chicken served with crispy potato chips and creamy coleslaw.', 22500, '15,000 - 30,000 UGX', 'Fast Food & Combos', '', 'https://images.unsplash.com/photo-1562967916-eb82221dfb92', ''],
        ['Lusaniya (Sharing Platter)', 'Large communal platter for 2+ people loaded with pilau, matooke, chicken, beef/goat, chapati, and greens.', 42500, '35,000 - 50,000 UGX', 'Fast Food & Combos', '', 'https://images.unsplash.com/photo-1547592180-85f173990554', 'https://www.instagram.com/reel/DYRhRTlg_0d/'],
    ];

    $aliases = [
        'Boo / Akeyo / Otigo (Okra)' => ['Boo / Akeyo / Otigo'],
        'Mulokonyi (Cow Hooves)' => ['Mulokonyi'],
        'Beef Stew / Pasted Beef' => ['Beef Stew'],
        'Goats Meat (Boiled / Fried / Pasted)' => ['Goats Meat'],
        'Fresh Fish / Fish in G-Nuts' => ['Fresh Fish'],
        'Local Chicken (Boiled / Stew)' => ['Local Chicken'],
        'Lusaniya (Sharing Platter)' => ['Lusaniya'],
    ];
    upsertMenuItems($db, $restaurantId, $dishes, $aliases);
}

seedGuluMenu($db);

function seedSpecialtyMenus(PDO $db): void {
    $restaurants = $db->query("SELECT id,name,cuisine FROM restaurants WHERE LOWER(cuisine) IN ('indian','italian')")
        ->fetchAll(PDO::FETCH_ASSOC);
    $restaurantIds = [];
    foreach ($restaurants as $restaurant) {
        $restaurantIds[strtolower((string)$restaurant['cuisine'])] = (int)$restaurant['id'];
    }

    $indian = [
        ['Roasted / Fried Pappadum', 'Crispy spiced lentil wafers served with raita or chutneys.', 3000, '3,000 UGX', 'Indian Starters', 'Vegetarian', 'https://images.unsplash.com/photo-1601050690597-df0568f70950', ''],
        ['Punjabi Samosa (3 pcs)', 'Crisp pastry pockets stuffed with spiced potatoes and peas.', 5000, '5,000 UGX', 'Indian Starters', 'Vegetarian', 'https://images.unsplash.com/photo-1601050690117-94f5f6fa8bd7', ''],
        ['Butter Naan / Tandoori Roti', 'Soft leavened flatbread baked in a clay tandoor oven and brushed with butter.', 6500, '5,000 - 8,000 UGX', 'Indian Breads', 'Vegetarian', 'https://images.unsplash.com/photo-1601050690597-df0568f70950', ''],
        ['Beef Pilau (Indian Spiced)', 'Fragrant masala rice cooked with tender chunks of beef and Indian spices.', 13000, '13,000 UGX', 'Indian Rice', '', 'https://images.unsplash.com/photo-1512058564366-18510be2db19', ''],
        ['Chicken Pilau (Indian Spiced)', 'Spiced aromatic rice simmered with boneless or bone-in chicken pieces.', 18000, '18,000 UGX', 'Indian Rice', '', 'https://images.unsplash.com/photo-1512058564366-18510be2db19', ''],
        ['Paneer Tikka Shashlik', 'Cubes of fresh cottage cheese marinated in Indian herbs and grilled with peppers and onions.', 20000, '20,000 UGX', 'Indian Vegetarian', 'Vegetarian', 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8', ''],
        ['Paneer Tikka Masala', 'Tandoor-grilled cottage cheese simmered in a spiced onion, tomato, ginger, and garlic gravy.', 20000, '20,000 UGX', 'Indian Vegetarian', 'Vegetarian', 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8', ''],
        ['Tandoori Chicken (Half / Full)', 'Chicken marinated in yogurt, ginger-garlic paste, and tandoori spices, roasted in a clay oven.', 31250, '22,500 - 40,000 UGX', 'Indian Mains', '', 'https://images.unsplash.com/photo-1599487488170-d11ec9c172f0', ''],
        ['Chicken Tikka Masala', 'Roasted marinated chicken chunks in a rich, creamy spiced tomato-onion curry sauce.', 25500, '23,000 - 28,000 UGX', 'Indian Mains', '', 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398', 'https://commons.wikimedia.org/wiki/File:Chicken_tikka_masala.jpg'],
        ['Chicken Saagwala / Kadai Chicken', 'Boneless chicken cooked either with spiced spinach (saagwala) or tossed with capsicum and coriander (kadai).', 23000, '23,000 UGX', 'Indian Mains', '', 'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398', ''],
        ['Mutton Do Piazza', 'Tender mutton pieces cooked with double onions, ginger, garlic, and tomato-based gravy.', 23000, '23,000 UGX', 'Indian Mains', '', 'https://images.unsplash.com/photo-1601050690117-94f5f6fa8bd7', ''],
        ['Chicken / Beef Biryani', 'Layered basmati rice slow-cooked with spiced chicken or beef, herbs, and caramelized onions.', 24000, '23,000 - 25,000 UGX', 'Indian Rice', '', 'https://images.unsplash.com/photo-1589302168068-964664d93dc0', ''],
    ];
    $italian = [
        ['Garlic Bread', 'Toasted Italian bread slices brushed with garlic butter and herbs.', 10000, '8,000 - 12,000 UGX', 'Italian Starters', 'Vegetarian', 'https://images.unsplash.com/photo-1573140401552-3fab0b24306f', 'https://commons.wikimedia.org/wiki/File:Garlic_bread.jpg'],
        ['Small Wood-Fired Pizza', 'Personal-sized thin-crust pizza topped with tomato sauce, mozzarella, and classic toppings.', 17500, '15,000 - 20,000 UGX', 'Italian Pizza', 'Vegetarian', 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002', ''],
        ['Spaghetti Bolognese', 'Steamed spaghetti pasta topped with rich minced beef ragu, parmesan or mozzarella cheese, and garlic toast.', 24000, '18,000 - 30,000 UGX', 'Italian Pasta', '', 'https://images.unsplash.com/photo-1551892374-ecf8754cf8b0', ''],
        ['Pasta Primavera', 'Spaghetti tossed with sauteed seasonal vegetables, garlic, fresh basil, tomato, and parmesan.', 25000, '25,000 UGX', 'Italian Pasta', 'Vegetarian', 'https://images.unsplash.com/photo-1473093295043-cdd812d0e601', ''],
        ['Tuscan Chicken Pasta', 'Spaghetti coated in a creamy, herb-infused tomato sauce with tender strips of chicken fillet.', 28000, '28,000 UGX', 'Italian Pasta', '', 'https://images.unsplash.com/photo-1533777857889-4be7c70b33f7', ''],
        ['Napoli / Pepperoni & Mushroom Pizza (Medium-Large)', 'Wood-fired Italian-style pizza topped with mozzarella, tomato base, pepperoni, and mushrooms.', 31500, '25,000 - 38,000 UGX', 'Italian Pizza', '', 'https://images.unsplash.com/photo-1579751626657-72bc17010498', ''],
    ];

    if (isset($restaurantIds['indian'])) upsertMenuItems($db, $restaurantIds['indian'], $indian);
    if (isset($restaurantIds['italian'])) upsertMenuItems($db, $restaurantIds['italian'], $italian);
}

seedSpecialtyMenus($db);

$localDishImages = [
    'Katogo' => '/Cuisines/assets/dishes/katogo-ugandan-food.jpg',
    'Mulokonyi' => '/Cuisines/assets/dishes/cow-hoof-stew.jpg',
    'Mulokonyi (Cow Hooves)' => '/Cuisines/assets/dishes/cow-hoof-stew.jpg',
    'Offals (Byenda)' => '/Cuisines/assets/dishes/ugandan-offals.jpg',
    'Beef Stew' => '/Cuisines/assets/dishes/chicken-biryani.jpg',
    'Beef Stew / Pasted Beef' => '/Cuisines/assets/dishes/chicken-biryani.jpg',
    'Goats Meat' => '/Cuisines/assets/dishes/ugandan-goat-meat.jpg',
    'Goats Meat (Boiled / Fried / Pasted)' => '/Cuisines/assets/dishes/ugandan-goat-meat.jpg',
    'Fresh Fish' => '/Cuisines/assets/dishes/tilapia-fish-ugandan.jpg',
    'Fresh Fish / Fish in G-Nuts' => '/Cuisines/assets/dishes/tilapia-fish-ugandan.jpg',
    'Local Chicken' => '/Cuisines/assets/dishes/ugandan-local-chicken.jpg',
    'Local Chicken (Boiled / Stew)' => '/Cuisines/assets/dishes/ugandan-local-chicken.jpg',
    'Ugandan Rolex' => '/Cuisines/assets/dishes/ugandan-rolex.jpg',
    'Pork with Chips / Cassava' => '/Cuisines/assets/dishes/ugandan-pork-chips.jpg',
    'Beans & Posho / Matooke' => '/Cuisines/assets/dishes/ugandan-beans-posho.jpg',
    'Boo / Akeyo / Otigo' => '/Cuisines/assets/dishes/ugandan-okra-stew.jpg',
    'Boo / Akeyo / Otigo (Okra)' => '/Cuisines/assets/dishes/ugandan-okra-stew.jpg',
    'Chicken Tikka Masala' => '/Cuisines/assets/dishes/chicken-tikka-masala.jpg',
    'Chicken / Beef Biryani' => '/Cuisines/assets/dishes/chicken-biryani.jpg',
    'Tandoori Chicken' => '/Cuisines/assets/dishes/tandoori-chicken.jpg',
    'Tandoori Chicken (Half / Full)' => '/Cuisines/assets/dishes/tandoori-chicken.jpg',
    'Paneer Tikka Masala' => '/Cuisines/assets/dishes/paneer-tikka-masala.jpg',
    'Mutton Do Piazza' => '/Cuisines/assets/dishes/mutton-curry.jpg',
    'Malakwang' => '/Cuisines/assets/dishes/malakwang.jpg',
    'Chicken & Chips with Coleslaw' => '/Cuisines/assets/dishes/chicken-chips.jpg',
    'Chicken Combo' => '/Cuisines/assets/dishes/chicken-combo.jpg',
    'Lusaniya' => '/Cuisines/assets/dishes/lusaniya.jpg',
    'Lusaniya (Sharing Platter)' => '/Cuisines/assets/dishes/lusaniya.jpg',
    'Omelette Combo' => '/Cuisines/assets/dishes/omelette-combo.jpg',
    'Pilau with Kachumbali' => '/Cuisines/assets/dishes/pilau.jpg',
    'Vegetable Pulao' => '/Cuisines/assets/dishes/vegetable-pulao.jpg',
];
$updateDishImage = $db->prepare('UPDATE menu_items SET image=? WHERE name=?');
foreach ($localDishImages as $name => $image) {
    $updateDishImage->execute([$image, $name]);
}
$db->exec("UPDATE restaurants SET image='/Cuisines/assets/dishes/katogo-ugandan-food.jpg' WHERE cuisine='Gulu'");
$db->exec("UPDATE restaurants SET image='/Cuisines/assets/dishes/paneer-tikka-masala.jpg' WHERE cuisine='Indian'");
$db->exec("UPDATE restaurants SET image='/Cuisines/assets/dishes/paneer-tikka-masala.jpg' WHERE cuisine='Italian'");

$rawBody = file_get_contents('php://input');
$body = json_decode($rawBody ?: '[]', true);
if (!is_array($body)) $body = [];
$path = trim(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), '/');
$segments = explode('/', $path);
$apiPos = array_search('api', $segments, true);
if ($apiPos !== false) $segments = array_slice($segments, $apiPos + 1);
$resource = $segments[0] ?? '';
$id = isset($segments[1]) ? (int)$segments[1] : null;
$method = $_SERVER['REQUEST_METHOD'];

try {
    if ($resource === 'health') {
        echo json_encode(['success' => true, 'status' => 'online', 'database' => 'mysql']);
    } elseif ($resource === 'restaurants' && $id && $method === 'GET') {
        $r = $db->prepare('SELECT * FROM restaurants WHERE id=?'); $r->execute([$id]); $restaurant=$r->fetch(PDO::FETCH_ASSOC);
        if (!$restaurant) fail('Restaurant not found',404);
        $m = $db->prepare('SELECT * FROM menu_items WHERE restaurant_id=? ORDER BY category,name'); $m->execute([$id]); $items=$m->fetchAll(PDO::FETCH_ASSOC);
        $restaurant['image'] = appImageUrl((string)($restaurant['image'] ?? ''));
        foreach ($items as &$item) {
            $item['image'] = appImageUrl((string)($item['image'] ?? ''));
        }
        unset($item);
        echo json_encode(['success'=>true,'data'=>['restaurant'=>$restaurant,'items'=>$items]]);
    } elseif ($resource === 'restaurants' && $method === 'GET') {
        $q = strtolower(trim((string)($_GET['q'] ?? '')));
        $cuisine = strtolower(trim((string)($_GET['cuisine'] ?? '')));
        $rows = $db->query('SELECT * FROM restaurants WHERE open=1 ORDER BY rating DESC')->fetchAll(PDO::FETCH_ASSOC);
        $rows = array_values(array_filter($rows, function($r) use ($q,$cuisine) {
            return (!$q || str_contains(strtolower($r['name'].' '.$r['cuisine'].' '.$r['description']), $q))
                && (!$cuisine || strtolower($r['cuisine']) === $cuisine);
        }));
        foreach ($rows as &$row) {
            $row['image'] = appImageUrl((string)($row['image'] ?? ''));
        }
        unset($row);
        echo json_encode(['success'=>true,'data'=>$rows]);
    } elseif ($resource === 'restaurants' && $method === 'POST') {
        $sql = $db->prepare('INSERT INTO restaurants (name,cuisine,rating,delivery_fee,delivery_time,distance,image,description) VALUES (?,?,?,?,?,?,?,?)');
        $sql->execute([$body['name'] ?? '',$body['cuisine'] ?? 'Other',0,(int)($body['delivery_fee'] ?? 0),$body['delivery_time'] ?? '30-40 min',$body['distance'] ?? 'New','',$body['description'] ?? '']);
        echo json_encode(['success'=>true,'id'=>(int)$db->lastInsertId()]);
    } elseif ($resource === 'menu' && $method === 'POST') {
        $sql=$db->prepare('INSERT INTO menu_items (restaurant_id,name,description,price,price_label,image,category,dietary,image_source_url,sold_out) VALUES (?,?,?,?,?,?,?,?,?,?)');
        $sql->execute([
            (int)$body['restaurant_id'],
            (string)$body['name'],
            (string)($body['description'] ?? ''),
            (int)$body['price'],
            (string)($body['price_label'] ?? ''),
            '',
            (string)($body['category'] ?? 'Main'),
            (string)($body['dietary'] ?? ''),
            (string)($body['image_source_url'] ?? ''),
            (int)($body['sold_out'] ?? 0),
        ]);
        echo json_encode(['success'=>true,'id'=>(int)$db->lastInsertId()]);
    } elseif ($resource === 'menu' && $id && $method === 'PUT') {
        $sql=$db->prepare('UPDATE menu_items SET name=?,description=?,price=?,category=?,dietary=?,sold_out=? WHERE id=?');
        $sql->execute([(string)$body['name'],(string)($body['description'] ?? ''),(int)$body['price'],(string)($body['category'] ?? 'Main'),(string)($body['dietary'] ?? ''),(int)($body['sold_out'] ?? 0),$id]);
        echo json_encode(['success'=>true]);
    } elseif ($resource === 'orders' && $method === 'POST') {
        foreach (['restaurant_id','items'] as $key) if (!isset($body[$key])) fail('Missing '.$key);
        $restaurantCheck=$db->prepare('SELECT id FROM restaurants WHERE id=?');
        $restaurantCheck->execute([(int)$body['restaurant_id']]);
        if (!$restaurantCheck->fetchColumn()) fail('Restaurant not found',404);
        $items = is_array($body['items']) ? $body['items'] : [];
        if (count($items) === 0) fail('Cart is empty');

        $menuSql = $db->prepare('SELECT id, restaurant_id, name, price, sold_out FROM menu_items WHERE id=?');
        $normalizedItems = [];
        $calculatedTotal = 0;
        foreach ($items as $cartItem) {
            $itemId = (int)($cartItem['item']['id'] ?? $cartItem['id'] ?? 0);
            $quantity = (int)($cartItem['quantity'] ?? 1);
            if ($itemId <= 0 || $quantity <= 0) fail('Invalid cart item');
            $menuSql->execute([$itemId]);
            $menuItem = $menuSql->fetch(PDO::FETCH_ASSOC);
            if (!$menuItem || (int)$menuItem['sold_out'] === 1) fail('Menu item unavailable',409);
            if ((int)$menuItem['restaurant_id'] !== (int)$body['restaurant_id']) fail('Cart contains items from another restaurant',400);
            $subtotal = (int)$menuItem['price'] * $quantity;
            $calculatedTotal += $subtotal;
            $normalizedItems[] = [
                'id'=>$itemId,
                'name'=>$menuItem['name'],
                'price'=>(int)$menuItem['price'],
                'quantity'=>$quantity,
                'subtotal'=>$subtotal,
            ];
        }
        $deliveryFee = 0;
        if (($body['order_type'] ?? 'delivery') === 'delivery') {
            $restaurantSql = $db->prepare('SELECT delivery_fee FROM restaurants WHERE id=?');
            $restaurantSql->execute([(int)$body['restaurant_id']]);
            $deliveryFee = (int)($restaurantSql->fetchColumn() ?: 0);
        }
        $calculatedTotal += $deliveryFee;

        try {
            $db->beginTransaction();
            $sql=$db->prepare('INSERT INTO orders (user_id,restaurant_id,items,total,status,payment_status,order_type,payment_method,address,phone,instructions,customer_latitude,customer_longitude,customer_location_updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
            $latitude = isset($body['customer_latitude']) ? (float)$body['customer_latitude'] : null;
            $longitude = isset($body['customer_longitude']) ? (float)$body['customer_longitude'] : null;
            $locationUpdatedAt = $latitude !== null && $longitude !== null ? date('Y-m-d H:i:s') : null;
            $sql->execute([(int)($body['user_id'] ?? 0),(int)$body['restaurant_id'],json_encode($normalizedItems),$calculatedTotal,'received','unpaid',(string)($body['order_type'] ?? 'delivery'),(string)($body['payment_method'] ?? 'cash'),(string)($body['address'] ?? ''),(string)($body['phone'] ?? ''),(string)($body['instructions'] ?? ''),$latitude,$longitude,$locationUpdatedAt]);
            $orderId=(int)$db->lastInsertId();
            $itemSql=$db->prepare('INSERT INTO order_items (order_id,menu_item_id,name,unit_price,quantity,subtotal) VALUES (?,?,?,?,?,?)');
            foreach ($normalizedItems as $item) {
                $itemSql->execute([$orderId,$item['id'],$item['name'],$item['price'],$item['quantity'],$item['subtotal']]);
            }
            $db->commit();
        } catch (Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            throw $e;
        }
        echo json_encode(['success'=>true,'data'=>['id'=>$orderId,'status'=>'received','total'=>$calculatedTotal]]);
    } elseif ($resource === 'orders' && $method === 'GET') {
        $where=''; $params=[];
        if (!empty($_GET['user_id'])) { $where='WHERE user_id=?'; $params=[(int)$_GET['user_id']]; }
        $sql=$db->prepare('SELECT o.*,r.name restaurant_name,u.name customer_name FROM orders o LEFT JOIN restaurants r ON r.id=o.restaurant_id LEFT JOIN users u ON u.id=o.user_id '.$where.' ORDER BY o.id DESC');
        $sql->execute($params); $rows=$sql->fetchAll(PDO::FETCH_ASSOC);
        foreach($rows as &$r){ $r['items']=json_decode($r['items'],true); }
        echo json_encode(['success'=>true,'data'=>$rows]);
    } elseif ($resource === 'orders' && $id && ($segments[2] ?? '') === 'payment' && $method === 'PATCH') {
        requireAdminAccount($db);
        $paymentStatus=(string)($body['payment_status'] ?? '');
        if (!in_array($paymentStatus,['unpaid','paid','refunded'],true)) fail('Invalid payment status');
        $exists=$db->prepare('SELECT id FROM orders WHERE id=?');
        $exists->execute([$id]);
        if (!$exists->fetchColumn()) fail('Order not found',404);
        $sql=$db->prepare('UPDATE orders SET payment_status=?,payment_updated_at=CURRENT_TIMESTAMP WHERE id=?');
        $sql->execute([$paymentStatus,$id]);
        echo json_encode(['success'=>true,'data'=>['id'=>$id,'payment_status'=>$paymentStatus]]);
    } elseif ($resource === 'orders' && $id && ($segments[2] ?? '') === 'location' && $method === 'PATCH') {
        $latitude=(float)($body['customer_latitude'] ?? 0);
        $longitude=(float)($body['customer_longitude'] ?? 0);
        if ($latitude < -90 || $latitude > 90 || $longitude < -180 || $longitude > 180) fail('Invalid customer location');
        $sql=$db->prepare('UPDATE orders SET customer_latitude=?,customer_longitude=?,customer_location_updated_at=CURRENT_TIMESTAMP WHERE id=?');
        $sql->execute([$latitude,$longitude,$id]);
        if ($sql->rowCount() === 0) fail('Order not found',404);
        echo json_encode(['success'=>true,'data'=>['id'=>$id,'customer_latitude'=>$latitude,'customer_longitude'=>$longitude]]);
    } elseif ($resource === 'orders' && $id && $method === 'PATCH') {
        $allowed=['received','preparing','ready','out_for_delivery','delivered','cancelled','rejected'];
        $status=(string)($body['status'] ?? $_GET['status'] ?? '');
        if (!in_array($status,$allowed,true)) fail('Invalid status');
        $actor=requireAuthenticatedUser($db);
        $order=$db->prepare('SELECT status,payment_status,order_type FROM orders WHERE id=?');
        $order->execute([$id]);
        $current=$order->fetch(PDO::FETCH_ASSOC);
        if (!$current) fail('Order not found',404);
        if ($actor['role']==='staff') {
            if ($current['payment_status']!=='paid') fail('Only paid orders can be packed',403);
            $nextStaffStatus=$current['status']==='received' ? 'preparing' : ($current['status']==='preparing' ? 'ready' : '');
            if (!in_array($status,['preparing','ready'],true) || $status!==$nextStaffStatus) {
                fail('Staff can only move paid orders from received to preparing, then ready',403);
            }
        } elseif ($actor['role']==='rider') {
            $nextRiderStatus=$current['status']==='ready' ? 'out_for_delivery' : ($current['status']==='out_for_delivery' ? 'delivered' : '');
            if ($current['payment_status']!=='paid' || $current['order_type']!=='delivery' || $status!==$nextRiderStatus) {
                fail('Riders can only deliver paid delivery orders that are ready for pickup',403);
            }
        } elseif (!in_array($actor['role'],['admin','owner'],true)) {
            fail('Only restaurant staff, riders, admins, or the owner can update order status',403);
        }
        $sql=$db->prepare('UPDATE orders SET status=? WHERE id=?'); $sql->execute([$status,$id]);
        echo json_encode(['success'=>true,'status'=>$status]);
    } elseif ($resource === 'auth' && $segments[1] === 'register' && $method === 'POST') {
        $allowedRoles=['customer','owner','rider'];
        $name=trim((string)($body['name'] ?? ''));
        $email=strtolower(trim((string)($body['email'] ?? '')));
        $password=(string)($body['password'] ?? '');
        $role=(string)($body['role'] ?? 'customer');
        $restaurantId=(int)($body['restaurant_id'] ?? 0);
        if ($name === '' || !filter_var($email,FILTER_VALIDATE_EMAIL)) fail('Valid name and email are required');
        if (strlen($password)<8) fail('Password must be at least 8 characters');
        if (!in_array($role,$allowedRoles,true)) fail('Invalid role');
        $check=$db->prepare('SELECT id FROM users WHERE email=?'); $check->execute([$email]);
        if ($check->fetchColumn()) fail('Email already registered',409);
        $ownerLockAcquired=false;
        if ($role==='owner') {
            $lockResult=$db->query("SELECT GET_LOCK('cuisines_owner_account_creation',10)")->fetchColumn();
            if ((int)$lockResult!==1) fail('Owner registration is temporarily unavailable. Please try again.',503);
            $ownerLockAcquired=true;
            $ownerCount=(int)$db->query("SELECT COUNT(*) FROM users WHERE role='owner'")->fetchColumn();
            if ($ownerCount>0) {
                $db->query("SELECT RELEASE_LOCK('cuisines_owner_account_creation')");
                $ownerLockAcquired=false;
                fail('An owner account already exists.',409);
            }
        }
        try {
            $status=$role==='rider' ? 'pending' : 'active';
            $sql=$db->prepare('INSERT INTO users (name,email,password,role,phone,status,restaurant_id,staff_role) VALUES (?,?,?,?,?,?,?,NULL)');
            $sql->execute([$name,$email,password_hash($password,PASSWORD_DEFAULT),$role,(string)($body['phone'] ?? ''),$status,$restaurantId ?: null]);
            $uid=(int)$db->lastInsertId();
            if ($role==='rider') {
                $rider=$db->prepare('INSERT INTO rider_profiles (user_id,vehicle_type,vehicle_plate) VALUES (?,?,?)');
                $rider->execute([$uid,(string)($body['vehicle_type'] ?? ''),(string)($body['vehicle_plate'] ?? '')]);
            }
            if ($ownerLockAcquired) {
                $db->query("SELECT RELEASE_LOCK('cuisines_owner_account_creation')");
                $ownerLockAcquired=false;
            }
            echo json_encode(['success'=>true,'data'=>['id'=>$uid,'name'=>$name,'email'=>$email,'role'=>$role,'staff_role'=>null,'status'=>$status,'token'=>createUserSession($db,$uid)]]);
        } catch (Throwable $e) {
            if ($ownerLockAcquired) $db->query("SELECT RELEASE_LOCK('cuisines_owner_account_creation')");
            throw $e;
        }
    } elseif ($resource === 'auth' && $segments[1] === 'login' && $method === 'POST') {
        $email=strtolower(trim((string)($body['email'] ?? '')));
        $sql=$db->prepare('SELECT * FROM users WHERE email=?'); $sql->execute([$email]); $u=$sql->fetch(PDO::FETCH_ASSOC);
        if (!$u || !password_verify((string)($body['password'] ?? ''),$u['password'])) fail('Invalid credentials',401);
        if (($u['status'] ?? 'active')==='pending') fail('Account awaiting verification',403);
        if (($u['status'] ?? 'active')==='suspended') fail('Account suspended',403);
        unset($u['password']);
        $u['token']=createUserSession($db,(int)$u['id']);
        echo json_encode(['success'=>true,'data'=>$u]);
    } elseif ($resource === 'account' && ($segments[1] ?? '') === 'profile' && $method === 'PATCH') {
        $user=requireAuthenticatedUser($db);
        $userId=(int)$user['id'];
        $name=trim((string)($body['name'] ?? ''));
        $email=strtolower(trim((string)($body['email'] ?? '')));
        $phone=trim((string)($body['phone'] ?? ''));
        if ($name==='' || strlen($name)>191 || !filter_var($email,FILTER_VALIDATE_EMAIL) || strlen($email)>191) {
            fail('Valid name and email are required');
        }
        if (strlen($phone)>50) fail('Phone number must be 50 characters or fewer');
        $check=$db->prepare('SELECT id FROM users WHERE email=? AND id<>?');
        $check->execute([$email,$userId]);
        if ($check->fetchColumn()) fail('Email already registered',409);
        $update=$db->prepare('UPDATE users SET name=?,email=?,phone=? WHERE id=?');
        $update->execute([$name,$email,$phone==='' ? null : $phone,$userId]);
        $profile=$db->prepare('SELECT id,name,email,role,phone,status,staff_role FROM users WHERE id=?');
        $profile->execute([$userId]);
        echo json_encode(['success'=>true,'data'=>$profile->fetch(PDO::FETCH_ASSOC)]);
    } elseif ($resource === 'admin' && ($segments[1] ?? '') === 'users' && $method === 'POST') {
        requireOwnerAccount($db);
        $name=trim((string)($body['name'] ?? ''));
        $email=strtolower(trim((string)($body['email'] ?? '')));
        $password=(string)($body['password'] ?? '');
        if ($name === '' || !filter_var($email,FILTER_VALIDATE_EMAIL)) fail('Valid name and email are required');
        if (strlen($password)<8) fail('Password must be at least 8 characters');
        $check=$db->prepare('SELECT id FROM users WHERE email=?');
        $check->execute([$email]);
        if ($check->fetchColumn()) fail('Email already registered',409);
        $sql=$db->prepare("INSERT INTO users (name,email,password,role,phone,status) VALUES (?,?,?,'admin',?,'active')");
        $sql->execute([$name,$email,password_hash($password,PASSWORD_DEFAULT),(string)($body['phone'] ?? '')]);
        $id=(int)$db->lastInsertId();
        $token=createUserSession($db,$id);
        echo json_encode(['success'=>true,'data'=>['id'=>$id,'name'=>$name,'email'=>$email,'role'=>'admin','phone'=>(string)($body['phone'] ?? ''),'status'=>'active','token'=>$token]]);
    } elseif ($resource === 'owner' && ($segments[1] ?? '') === 'staff' && $method === 'POST') {
        requireOwnerAccount($db);
        $name=trim((string)($body['name'] ?? ''));
        $email=strtolower(trim((string)($body['email'] ?? '')));
        $password=(string)($body['password'] ?? '');
        $staffRole=(string)($body['staff_role'] ?? '');
        if ($name==='' || strlen($name)>191 || !filter_var($email,FILTER_VALIDATE_EMAIL) || strlen($email)>191) {
            fail('Valid name and email are required');
        }
        if (strlen($password)<8) fail('Password must be at least 8 characters');
        if (!in_array($staffRole,['manager','kitchen','cashier'],true)) fail('Invalid staff role');
        $check=$db->prepare('SELECT id FROM users WHERE email=?');
        $check->execute([$email]);
        if ($check->fetchColumn()) fail('Email already registered',409);
        $sql=$db->prepare("INSERT INTO users (name,email,password,role,phone,status,restaurant_id,staff_role) VALUES (?,?,?,'staff',NULL,'active',NULL,?)");
        $sql->execute([$name,$email,password_hash($password,PASSWORD_DEFAULT),$staffRole]);
        $id=(int)$db->lastInsertId();
        echo json_encode(['success'=>true,'data'=>[
            'id'=>$id,
            'name'=>$name,
            'email'=>$email,
            'role'=>'staff',
            'staff_role'=>$staffRole,
            'status'=>'active',
            'phone'=>null,
        ]]);
    } elseif ($resource === 'owner' && ($segments[1] ?? '') === 'users' && ($segments[2] ?? '') === 'password' && $method === 'PATCH') {
        $owner=requireOwnerAccount($db);
        $ownerId=(int)$owner['id'];
        $email=strtolower(trim((string)($body['email'] ?? '')));
        $password=(string)($body['new_password'] ?? '');
        if (!filter_var($email,FILTER_VALIDATE_EMAIL) || strlen($email)>191) fail('A valid user email is required');
        if (strlen($password)<8) fail('Password must be at least 8 characters');
        $target=$db->prepare('SELECT id FROM users WHERE email=?');
        $target->execute([$email]);
        $targetId=$target->fetchColumn();
        if (!$targetId) fail('User not found',404);
        if ((int)$targetId===$ownerId) fail('You can only reset passwords for other accounts');
        $db->beginTransaction();
        try {
            $update=$db->prepare('UPDATE users SET password=? WHERE id=?');
            $update->execute([password_hash($password,PASSWORD_DEFAULT),(int)$targetId]);
            $sessions=$db->prepare('DELETE FROM user_sessions WHERE user_id=?');
            $sessions->execute([(int)$targetId]);
            $db->commit();
        } catch (Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            throw $e;
        }
        echo json_encode(['success'=>true,'data'=>['email'=>$email,'sessions_revoked'=>$sessions->rowCount()]]);
    } elseif ($resource === 'favorites' && $method === 'GET') {
        $userId=(int)($_GET['user_id'] ?? 0);
        $sql=$db->prepare('SELECT restaurant_id FROM favorites WHERE user_id=?');
        $sql->execute([$userId]);
        echo json_encode(['success'=>true,'data'=>$sql->fetchAll(PDO::FETCH_COLUMN)]);
    } elseif ($resource === 'favorites' && $method === 'POST') {
        $sql=$db->prepare('INSERT INTO favorites (user_id,restaurant_id) VALUES (?,?) ON DUPLICATE KEY UPDATE restaurant_id=VALUES(restaurant_id)');
        $sql->execute([(int)$body['user_id'],(int)$body['restaurant_id']]);
        echo json_encode(['success'=>true]);
    } elseif ($resource === 'favorites' && $method === 'DELETE') {
        $sql=$db->prepare('DELETE FROM favorites WHERE user_id=? AND restaurant_id=?'); $sql->execute([(int)$body['user_id'],(int)$body['restaurant_id']]); echo json_encode(['success'=>true]);
    } elseif ($resource === 'analytics' && $method === 'GET') {
        $revenue=(int)$db->query('SELECT COALESCE(SUM(total),0) FROM orders')->fetchColumn();
        $orders=(int)$db->query('SELECT COUNT(*) FROM orders')->fetchColumn();
        $users=(int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn();
        $restaurants=(int)$db->query('SELECT COUNT(*) FROM restaurants')->fetchColumn();
        $top=$db->query('SELECT r.name,COUNT(o.id) orders,SUM(o.total) revenue FROM orders o JOIN restaurants r ON r.id=o.restaurant_id GROUP BY r.id ORDER BY orders DESC LIMIT 5')->fetchAll(PDO::FETCH_ASSOC);
        echo json_encode(['success'=>true,'data'=>['revenue'=>$revenue,'orders'=>$orders,'users'=>$users,'restaurants'=>$restaurants,'top'=>$top]]);
    } elseif ($resource === 'users' && $id && $method === 'DELETE') {
        $actor=requireAdminAccount($db);
        if ((int)$actor['id']===$id) fail('You cannot delete your own account',403);

        $db->beginTransaction();
        try {
            $exists=$db->prepare('SELECT id,role,status FROM users WHERE id=? FOR UPDATE');
            $exists->execute([$id]);
            $target=$exists->fetch(PDO::FETCH_ASSOC);
            if (!$target) {
                $db->rollBack();
                fail('User not found',404);
            }
            if ((string)$target['role']==='owner') {
                $db->rollBack();
                fail('The owner account cannot be deleted by an administrator',403);
            }
            if ((string)$target['status']!=='active') {
                $db->rollBack();
                fail('Only approved users can be deleted',409);
            }

            $orders=$db->prepare('UPDATE orders SET user_id=NULL WHERE user_id=?');
            $orders->execute([$id]);
            $reviews=$db->prepare('UPDATE reviews SET user_id=NULL WHERE user_id=?');
            $reviews->execute([$id]);
            $favorites=$db->prepare('DELETE FROM favorites WHERE user_id=?');
            $favorites->execute([$id]);
            $delete=$db->prepare('DELETE FROM users WHERE id=?');
            $delete->execute([$id]);
            $db->commit();
        } catch (Throwable $e) {
            if ($db->inTransaction()) $db->rollBack();
            throw $e;
        }
        echo json_encode(['success'=>true,'data'=>['id'=>$id,'deleted'=>true]]);
    } elseif ($resource === 'users' && $id && in_array($method,['PATCH','POST'],true)) {
        $actor=requireAdminAccount($db);
        $status=(string)($body['status'] ?? $_GET['status'] ?? '');
        if (!in_array($status,['active','suspended'],true)) fail('Invalid user status');
        $exists=$db->prepare('SELECT id,role FROM users WHERE id=?');
        $exists->execute([$id]);
        $target=$exists->fetch(PDO::FETCH_ASSOC);
        if (!$target) fail('User not found',404);
        if ((string)$target['role']==='owner') fail('Admin accounts cannot approve or reject owner accounts',403);
        if ((int)$actor['id']===$id && $status==='suspended') fail('You cannot suspend your own account',403);
        $sql=$db->prepare('UPDATE users SET status=? WHERE id=?');
        $sql->execute([$status,$id]);
        echo json_encode(['success'=>true,'data'=>['id'=>$id,'status'=>$status]]);
    } elseif ($resource === 'users' && $method === 'GET') {
        $rows=$db->query('SELECT id,name,email,role,phone,status,restaurant_id,staff_role FROM users')->fetchAll(PDO::FETCH_ASSOC);
        echo json_encode(['success'=>true,'data'=>$rows]);
    } else {
        fail('Endpoint not found',404);
    }
} catch (Throwable $e) {
    fail($e->getMessage(),500);
}
