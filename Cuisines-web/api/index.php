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

function bearerToken(): ?string {
    $headers = function_exists('getallheaders') ? getallheaders() : [];
    $header = trim((string)($_SERVER['HTTP_AUTHORIZATION']
        ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
        ?? $headers['Authorization']
        ?? $headers['authorization']
        ?? ''));
    if (!preg_match('/^Bearer\s+([a-f0-9]{64})$/i', $header, $matches)) return null;
    return strtolower($matches[1]);
}

function authenticatedUser(PDO $db): ?array {
    $token = bearerToken();
    if ($token === null) return null;
    $sql = $db->prepare('SELECT u.id,u.name,u.email,u.role,u.phone,u.status,u.restaurant_id,u.staff_role FROM auth_tokens t INNER JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.expires_at>UTC_TIMESTAMP() AND u.status=?');
    $sql->execute([hash('sha256', $token), 'active']);
    $user = $sql->fetch(PDO::FETCH_ASSOC);
    return $user ?: null;
}

function requireUser(PDO $db, array $roles = []): array {
    $user = authenticatedUser($db);
    if (!$user) fail('Sign in required', 401);
    if ($roles && !in_array($user['role'], $roles, true)) fail('You are not authorized to perform this action', 403);
    return $user;
}

function createAuthToken(PDO $db, int $userId): string {
    $token = bin2hex(random_bytes(32));
    $sql = $db->prepare('INSERT INTO auth_tokens (token_hash,user_id,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 DAY))');
    $sql->execute([hash('sha256', $token), $userId]);
    return $token;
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
$db->exec('CREATE TABLE IF NOT EXISTS auth_tokens (
 token_hash CHAR(64) NOT NULL PRIMARY KEY,
 user_id INT UNSIGNED NOT NULL,
 expires_at DATETIME NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_auth_tokens_user_id (user_id),
 CONSTRAINT fk_auth_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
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
$db->exec("UPDATE users SET role='owner' WHERE role='staff'");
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
        ['Gulu Kitchen','Gulu',4.8,3000,'25-35 min','1.2 km','https://images.unsplash.com/photo-1547592180-85f173990554','Traditional Gulu local favourites',[
            ['Katogo','Fresh matooke or cassava with beans, beef, offals, or groundnut sauce',5000,'Breakfast','Halal','https://commons.wikimedia.org/wiki/File:Katogo_breakfast_in_UGANDA_uGANDAN_FOOD.jpg'],
            ['Malakwang','Tangy Acholi greens cooked in groundnut paste with sweet potatoes or kwon kal',8000,'Main','Vegetarian','https://amunafoods.com/malakwang/'],
            ['Boo / Akeyo / Otigo','Northern leafy greens pasted with groundnuts; served with kwon, posho, or sweet potatoes',8000,'Main','Vegetarian','https://roru-site-full.vercel.app/en/recipes/ug-010.html'],
            ['Beans & Posho / Matooke','Stewed beans served with posho, matooke, rice, or kalo',6000,'Main','Vegetarian','https://www.tiktok.com/@cook.and.bake.wit/video/7500164653008440631'],
            ['Mulokonyi','Slow-cooked cow hooves stew with matooke, rice, posho, or kalo',8000,'Main','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7509435599728692536'],
            ['Offals (Byenda)','Stewed tripe and offals with matooke, rice, posho, or kalo',8000,'Main','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7509435599728692536'],
            ['Beef Stew','Boiled or pasted beef served with matooke, rice, posho, or sweet potatoes',10000,'Main','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7500164653008440631'],
            ['Goats Meat','Tender boiled, fried, or pasted goat meat with matooke, rice, posho, or kalo',10000,'Main','Halal','https://www.tiktok.com/@marie_o256/video/7488360153222253879'],
            ['Fresh Fish','Tilapia or Nile perch boiled, fried, or in groundnut sauce with local staples',12000,'Main',''],
            ['Local Chicken','Traditional free-range chicken stew with matooke, rice, posho, yams, or kalo',12000,'Main','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7483956699091537157'],
            ['Ugandan Rolex','Vegetable egg omelette rolled inside a warm chapati',4000,'Fast food','Vegetarian','https://www.tasteatlas.com/rolex'],
            ['Pork with Chips / Cassava','Pan-fried or roasted pork pieces with chips, cassava, and kachumbali',10000,'Fast food',''],
            ['Omelette Combo','Omelette with avocado, salad, chips, brown rice, and chapati',6000,'Combo','Vegetarian','https://www.tasteofhome.com/recipes/east-african-rolex-rolled-eggs/'],
            ['Chicken Combo','Fried or roasted chicken with chips, brown rice, chapati, avocado, and salad',7000,'Combo','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7506842391819619640'],
            ['Pilau with Kachumbali','Spiced East African rice with beef or chicken and tomato-onion salad',10000,'Main','Halal','https://www.tiktok.com/@rahimfoods/video/7594057688368024854'],
            ['Vegetable Pulao','Aromatic spiced rice tossed with mixed vegetables',12000,'Main','Vegetarian','https://www.orchidcafeug.com/'],
            ['Chicken & Chips with Coleslaw','Roasted or deep-fried chicken with crispy chips and creamy coleslaw',30000,'Combo','Halal',''],
            ['Lusaniya','Sharing platter for 2+ with pilau, matooke, chicken, beef or goat, chapati, and greens',50000,'Sharing','Halal','https://www.instagram.com/reel/DYRhRTlg_0d/']
        ]],
        ['Pasta Point','Italian',4.6,2500,'20-30 min','2.4 km','https://images.unsplash.com/photo-1473093295043-cdd812d0e601','Fresh pasta and wood-fired pizza',[
            ['Garlic Bread','Toasted Italian bread brushed with garlic butter and herbs',12000,'Starter','Vegetarian','https://commons.wikimedia.org/wiki/File:Garlic_bread.jpg'],
            ['Small Wood-Fired Pizza','Personal-sized thin-crust pizza with tomato sauce, mozzarella, and classic toppings',20000,'Pizza','Vegetarian',''],
            ['Spaghetti Bolognese','Spaghetti with rich minced beef ragù, parmesan or mozzarella, and garlic toast',30000,'Pasta','Halal',''],
            ['Pasta Primavera','Spaghetti with sautéed seasonal vegetables, garlic, basil, tomato, and parmesan',25000,'Pasta','Vegetarian',''],
            ['Tuscan Chicken Pasta','Spaghetti in creamy, herb-infused tomato sauce with tender chicken fillet',28000,'Pasta',''],
            ['Napoli / Pepperoni & Mushroom Pizza','Wood-fired pizza with mozzarella, tomato base, pepperoni, and mushrooms',38000,'Pizza','']
        ]],
        ['Spice Garden','Indian',4.7,3500,'30-40 min','3.1 km','https://images.unsplash.com/photo-1585937421612-70a008356fbe','Authentic curries and biryanis',[
            ['Roasted / Fried Pappadum','Crispy spiced lentil wafers served with raita or chutneys',3000,'Starter','Vegetarian',''],
            ['Punjabi Samosa','Three crisp pastry pockets stuffed with spiced potatoes and peas',5000,'Starter','Vegetarian',''],
            ['Butter Naan / Tandoori Roti','Soft flatbread baked in a clay tandoor and brushed with butter',8000,'Bread','Vegetarian',''],
            ['Beef Pilau','Fragrant masala rice cooked with tender chunks of beef and Indian spices',13000,'Rice','Halal',''],
            ['Chicken Pilau','Spiced aromatic rice simmered with chicken pieces',18000,'Rice','Halal',''],
            ['Paneer Tikka Shashlik','Cottage cheese marinated in Indian herbs, grilled with peppers and onions',20000,'Grill','Vegetarian',''],
            ['Paneer Tikka Masala','Tandoor-grilled cottage cheese in spiced onion, tomato, ginger, and garlic gravy',20000,'Curry','Vegetarian',''],
            ['Tandoori Chicken','Chicken marinated in yogurt and tandoori spices, roasted in a clay oven',40000,'Grill','Halal',''],
            ['Chicken Tikka Masala','Roasted chicken chunks in creamy spiced tomato-onion curry sauce',28000,'Curry','Halal','https://commons.wikimedia.org/wiki/File:Chicken_tikka_masala.jpg'],
            ['Chicken Saagwala / Kadai Chicken','Chicken cooked with spiced spinach or tossed with capsicum and coriander',23000,'Curry','Halal',''],
            ['Mutton Do Piazza','Mutton cooked with double onions, ginger, garlic, and tomato gravy',23000,'Curry','Halal',''],
            ['Chicken / Beef Biryani','Layered basmati rice slow-cooked with chicken or beef, herbs, and caramelized onions',25000,'Rice','Halal','']
        ]]
    ];
    $ri = $db->prepare('INSERT INTO restaurants (name,cuisine,rating,delivery_fee,delivery_time,distance,image,description) VALUES (?,?,?,?,?,?,?,?)');
    $mi = $db->prepare('INSERT INTO menu_items (restaurant_id,name,description,price,image,category,dietary) VALUES (?,?,?,?,?,?,?)');
    foreach ($seed as $s) {
        $ri->execute([$s[0],$s[1],$s[2],$s[3],$s[4],$s[5],$s[6],$s[7]]);
        $rid = (int)$db->lastInsertId();
        foreach ($s[8] as $i => $item) {
            $image = $item[5] ?? ('https://images.unsplash.com/photo-' . ($i === 0 ? '1547592180-85f173990554' : ($i === 1 ? '1565299624946-b28f40a0ae38' : '1565958011703-44f9829ba187')));
            $mi->execute([$rid,$item[0],$item[1],$item[2],$image,$item[3],$item[4]]);
        }
    }

    if (false) {
    $gulu = $db->prepare("SELECT id FROM restaurants WHERE cuisine='Gulu' OR cuisine='Ugandan' OR name LIKE '%Kampala%' OR name=? ORDER BY id LIMIT 1");
    $gulu->execute(['Gulu Kitchen']);
    $guluId = (int)($gulu->fetchColumn() ?: 0);
    if ($guluId === 0) {
        $guluInsert = $db->prepare("INSERT INTO restaurants (name,cuisine,rating,delivery_fee,delivery_time,distance,image,description) VALUES ('Gulu Kitchen','Gulu',4.8,3000,'25-35 min','1.2 km','https://images.unsplash.com/photo-1547592180-85f173990554','Traditional Gulu local favourites')");
        $guluInsert->execute();
        $guluId = (int)$db->lastInsertId();
    }
    $guluCheck = $db->prepare("SELECT COUNT(*) FROM menu_items WHERE restaurant_id=? AND name='Malakwang'");
    $guluCheck->execute([$guluId]);
    $guluRestaurant = $db->prepare('SELECT name FROM restaurants WHERE id=?');
    $guluRestaurant->execute([$guluId]);
    $needsUgandanMenu = (int)$guluCheck->fetchColumn() === 0 || $guluRestaurant->fetchColumn() !== 'Gulu Kitchen';
    if ($needsUgandanMenu) {
        $db->prepare('UPDATE restaurants SET name=?,cuisine=?,rating=?,delivery_fee=?,delivery_time=?,distance=?,description=? WHERE id=?')
            ->execute(['Gulu Kitchen','Gulu',4.8,3000,'25-35 min','1.2 km','Traditional Gulu local favourites',$guluId]);
        $db->prepare('DELETE FROM menu_items WHERE restaurant_id=?')->execute([$guluId]);
        $guluItems = [
            ['Katogo','Fresh matooke or cassava with beans, beef, offals, or groundnut sauce',5000,'Breakfast','Halal'],
            ['Malakwang','Tangy Acholi greens cooked in groundnut paste with sweet potatoes or kwon kal',8000,'Main','Vegetarian'],
            ['Boo / Akeyo / Otigo','Northern leafy greens pasted with groundnuts; served with kwon, posho, or sweet potatoes',8000,'Main','Vegetarian'],
            ['Beans & Posho / Matooke','Stewed beans served with posho, matooke, rice, or kalo',6000,'Main','Vegetarian'],
            ['Mulokonyi','Slow-cooked cow hooves stew with matooke, rice, posho, or kalo',8000,'Main','Halal'],
            ['Offals (Byenda)','Stewed tripe and offals with matooke, rice, posho, or kalo',8000,'Main','Halal'],
            ['Beef Stew','Boiled or pasted beef served with matooke, rice, posho, or sweet potatoes',10000,'Main','Halal'],
            ['Goats Meat','Tender boiled, fried, or pasted goat meat with matooke, rice, posho, or kalo',10000,'Main','Halal'],
            ['Fresh Fish','Tilapia or Nile perch boiled, fried, or in groundnut sauce with local staples',12000,'Main',''],
            ['Local Chicken','Traditional free-range chicken stew with matooke, rice, posho, yams, or kalo',12000,'Main','Halal'],
            ['Ugandan Rolex','Vegetable egg omelette rolled inside a warm chapati',4000,'Fast food','Vegetarian'],
            ['Pork with Chips / Cassava','Pan-fried or roasted pork pieces with chips, cassava, and kachumbali',10000,'Fast food',''],
            ['Omelette Combo','Omelette with avocado, salad, chips, brown rice, and chapati',6000,'Combo','Vegetarian'],
            ['Chicken Combo','Fried or roasted chicken with chips, brown rice, chapati, avocado, and salad',7000,'Combo','Halal'],
            ['Pilau with Kachumbali','Spiced East African rice with beef or chicken and tomato-onion salad',10000,'Main','Halal'],
            ['Vegetable Pulao','Aromatic spiced rice tossed with mixed vegetables',12000,'Main','Vegetarian'],
            ['Chicken & Chips with Coleslaw','Roasted or deep-fried chicken with crispy chips and creamy coleslaw',30000,'Combo','Halal'],
            ['Lusaniya','Sharing platter for 2+ with pilau, matooke, chicken, beef or goat, chapati, and greens',50000,'Sharing','Halal'],
        ];
        $guluMenu = $db->prepare('INSERT INTO menu_items (restaurant_id,name,description,price,image,category,dietary) VALUES (?,?,?,?,?,?,?)');
        foreach ($guluItems as $i => $item) {
            $image = 'https://images.unsplash.com/photo-' . ($i === 0 ? '1547592180-85f173990554' : ($i % 2 === 0 ? '1565958011703-44f9829ba187' : '1565299624946-b28f40a0ae38'));
            $guluMenu->execute([$guluId,$item[0],$item[1],$item[2],$image,$item[3],$item[4]]);
        }
    }
}

$gulu = $db->prepare("SELECT id FROM restaurants WHERE cuisine='Gulu' OR cuisine='Ugandan' OR name LIKE '%Kampala%' OR name=? ORDER BY id LIMIT 1");
$gulu->execute(['Gulu Kitchen']);
$guluId = (int)($gulu->fetchColumn() ?: 0);
if ($guluId === 0) {
    $guluInsert = $db->prepare("INSERT INTO restaurants (name,cuisine,rating,delivery_fee,delivery_time,distance,image,description) VALUES ('Gulu Kitchen','Gulu',4.8,3000,'25-35 min','1.2 km','https://images.unsplash.com/photo-1547592180-85f173990554','Traditional Gulu local favourites')");
    $guluInsert->execute();
    $guluId = (int)$db->lastInsertId();
}
$db->prepare('UPDATE restaurants SET name=?,cuisine=?,rating=?,delivery_fee=?,delivery_time=?,distance=?,description=? WHERE id=?')
    ->execute(['Gulu Kitchen','Gulu',4.8,3000,'25-35 min','1.2 km','Traditional Gulu local favourites',$guluId]);
$guluMenuCount = (int)$db->query("SELECT COUNT(*) FROM menu_items WHERE restaurant_id=$guluId")->fetchColumn();
$guluItems = [
        ['Katogo','Fresh matooke or cassava with beans, beef, offals, or groundnut sauce',5000,'Breakfast','Halal','https://commons.wikimedia.org/wiki/File:Katogo_breakfast_in_UGANDA_uGANDAN_FOOD.jpg'],
        ['Malakwang','Tangy Acholi greens cooked in groundnut paste with sweet potatoes or kwon kal',8000,'Main','Vegetarian','https://amunafoods.com/malakwang/'],
        ['Boo / Akeyo / Otigo','Northern leafy greens pasted with groundnuts; served with kwon, posho, or sweet potatoes',8000,'Main','Vegetarian','https://roru-site-full.vercel.app/en/recipes/ug-010.html'],
        ['Beans & Posho / Matooke','Stewed beans served with posho, matooke, rice, or kalo',6000,'Main','Vegetarian','https://www.tiktok.com/@cook.and.bake.wit/video/7500164653008440631'],
        ['Mulokonyi','Slow-cooked cow hooves stew with matooke, rice, posho, or kalo',8000,'Main','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7509435599728692536'],
        ['Offals (Byenda)','Stewed tripe and offals with matooke, rice, posho, or kalo',8000,'Main','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7509435599728692536'],
        ['Beef Stew','Boiled or pasted beef served with matooke, rice, posho, or sweet potatoes',10000,'Main','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7500164653008440631'],
        ['Goats Meat','Tender boiled, fried, or pasted goat meat with matooke, rice, posho, or kalo',10000,'Main','Halal','https://www.tiktok.com/@marie_o256/video/7488360153222253879'],
        ['Fresh Fish','Tilapia or Nile perch boiled, fried, or in groundnut sauce with local staples',12000,'Main','https://www.tiktok.com/@cook.and.bake.wit/video/7522039509928725816'],
        ['Local Chicken','Traditional free-range chicken stew with matooke, rice, posho, yams, or kalo',12000,'Main','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7483956699091537157'],
        ['Ugandan Rolex','Vegetable egg omelette rolled inside a warm chapati',4000,'Fast food','Vegetarian','https://www.tasteatlas.com/rolex'],
        ['Pork with Chips / Cassava','Pan-fried or roasted pork pieces with chips, cassava, and kachumbali',10000,'Fast food',''],
        ['Omelette Combo','Omelette with avocado, salad, chips, brown rice, and chapati',6000,'Combo','Vegetarian','https://www.tasteofhome.com/recipes/east-african-rolex-rolled-eggs/'],
        ['Chicken Combo','Fried or roasted chicken with chips, brown rice, chapati, avocado, and salad',7000,'Combo','Halal','https://www.tiktok.com/@cook.and.bake.wit/video/7506842391819619640'],
        ['Pilau with Kachumbali','Spiced East African rice with beef or chicken and tomato-onion salad',10000,'Main','Halal','https://www.tiktok.com/@rahimfoods/video/7594057688368024854'],
        ['Vegetable Pulao','Aromatic spiced rice tossed with mixed vegetables',12000,'Main','Vegetarian','https://www.orchidcafeug.com/'],
        ['Chicken & Chips with Coleslaw','Roasted or deep-fried chicken with crispy chips and creamy coleslaw',30000,'Combo','Halal',''],
        ['Lusaniya','Sharing platter for 2+ with pilau, matooke, chicken, beef or goat, chapati, and greens',50000,'Sharing','Halal','https://www.instagram.com/reel/DYRhRTlg_0d/'],
];
if ($guluMenuCount !== count($guluItems)) {
    $db->prepare('DELETE FROM menu_items WHERE restaurant_id=?')->execute([$guluId]);
    $guluMenu = $db->prepare('INSERT INTO menu_items (restaurant_id,name,description,price,image,category,dietary) VALUES (?,?,?,?,?,?,?)');
    foreach ($guluItems as $i => $item) {
        $image = $item[5] ?? ('https://images.unsplash.com/photo-' . ($i === 0 ? '1547592180-85f173990554' : ($i % 2 === 0 ? '1565958011703-44f9829ba187' : '1565299624946-b28f40a0ae38')));
        $guluMenu->execute([$guluId,$item[0],$item[1],$item[2],$image,$item[3],$item[4]]);
    }
}

$db->prepare("UPDATE menu_items SET image=?, dietary='' WHERE restaurant_id=? AND name='Fresh Fish'")
    ->execute(['https://www.tiktok.com/@cook.and.bake.wit/video/7522039509928725816',$guluId]);

$menuMigrations = [
    'Italian' => [
        ['Garlic Bread','Toasted Italian bread brushed with garlic butter and herbs',12000,'Starter','Vegetarian','https://commons.wikimedia.org/wiki/File:Garlic_bread.jpg'],
        ['Small Wood-Fired Pizza','Personal-sized thin-crust pizza with tomato sauce, mozzarella, and classic toppings',20000,'Pizza','Vegetarian',''],
        ['Spaghetti Bolognese','Spaghetti with rich minced beef ragù, parmesan or mozzarella, and garlic toast',30000,'Pasta','Halal',''],
        ['Pasta Primavera','Spaghetti with sautéed seasonal vegetables, garlic, basil, tomato, and parmesan',25000,'Pasta','Vegetarian',''],
        ['Tuscan Chicken Pasta','Spaghetti in creamy, herb-infused tomato sauce with tender chicken fillet',28000,'Pasta',''],
        ['Napoli / Pepperoni & Mushroom Pizza','Wood-fired pizza with mozzarella, tomato base, pepperoni, and mushrooms',38000,'Pizza',''],
    ],
    'Indian' => [
        ['Roasted / Fried Pappadum','Crispy spiced lentil wafers served with raita or chutneys',3000,'Starter','Vegetarian',''],
        ['Punjabi Samosa','Three crisp pastry pockets stuffed with spiced potatoes and peas',5000,'Starter','Vegetarian',''],
        ['Butter Naan / Tandoori Roti','Soft flatbread baked in a clay tandoor and brushed with butter',8000,'Bread','Vegetarian',''],
        ['Beef Pilau','Fragrant masala rice cooked with tender chunks of beef and Indian spices',13000,'Rice','Halal',''],
        ['Chicken Pilau','Spiced aromatic rice simmered with chicken pieces',18000,'Rice','Halal',''],
        ['Paneer Tikka Shashlik','Cottage cheese marinated in Indian herbs, grilled with peppers and onions',20000,'Grill','Vegetarian',''],
        ['Paneer Tikka Masala','Tandoor-grilled cottage cheese in spiced onion, tomato, ginger, and garlic gravy',20000,'Curry','Vegetarian',''],
        ['Tandoori Chicken','Chicken marinated in yogurt and tandoori spices, roasted in a clay oven',40000,'Grill','Halal',''],
        ['Chicken Tikka Masala','Roasted chicken chunks in creamy spiced tomato-onion curry sauce',28000,'Curry','Halal','https://commons.wikimedia.org/wiki/File:Chicken_tikka_masala.jpg'],
        ['Chicken Saagwala / Kadai Chicken','Chicken cooked with spiced spinach or tossed with capsicum and coriander',23000,'Curry','Halal',''],
        ['Mutton Do Piazza','Mutton cooked with double onions, ginger, garlic, and tomato gravy',23000,'Curry','Halal',''],
        ['Chicken / Beef Biryani','Layered basmati rice slow-cooked with chicken or beef, herbs, and caramelized onions',25000,'Rice','Halal',''],
    ],
];
foreach ($menuMigrations as $cuisine => $items) {
    $restaurant = $db->prepare('SELECT id FROM restaurants WHERE cuisine=? ORDER BY id LIMIT 1');
    $restaurant->execute([$cuisine]);
    $restaurantId = (int)$restaurant->fetchColumn();
    if ($restaurantId === 0) continue;
    $marker = $db->prepare('SELECT COUNT(*) FROM menu_items WHERE restaurant_id=?');
    $marker->execute([$restaurantId]);
    if ((int)$marker->fetchColumn() !== count($items)) {
        $db->prepare('DELETE FROM menu_items WHERE restaurant_id=?')->execute([$restaurantId]);
        $insert = $db->prepare('INSERT INTO menu_items (restaurant_id,name,description,price,image,category,dietary) VALUES (?,?,?,?,?,?,?)');
        foreach ($items as $i => $item) {
            $image = ($item[5] ?? '') ?: 'https://images.unsplash.com/photo-' . ($i % 2 === 0 ? '1565299624946-b28f40a0ae38' : '1565958011703-44f9829ba187');
            $insert->execute([$restaurantId,$item[0],$item[1],$item[2],$image,$item[3],$item[4]]);
        }
    }
}

$db->exec("UPDATE restaurants SET image='/dish.svg'");

$dishImages = [
    'Katogo' => '/dishes/katogo-ugandan-food.jpg',
    'Malakwang' => '/dishes/dek-agira.jpg',
    'Boo / Akeyo / Otigo' => '/dishes/dek-agira.jpg',
    'Beans & Posho / Matooke' => '/dishes/ugandan-beans-posho.jpg',
    'Mulokonyi' => '/dishes/cow-hoof-stew.jpg',
    'Offals (Byenda)' => '/dishes/ugandan-offals.jpg',
    'Beef Stew' => '/dishes/ugandan-goat-meat.jpg',
    'Goats Meat' => '/dishes/ugandan-goat-meat.jpg',
    'Fresh Fish' => '/dishes/tilapia-fish-ugandan.jpg',
    'Local Chicken' => '/dishes/ugandan-local-chicken.jpg',
    'Ugandan Rolex' => '/dishes/ugandan-rolex.jpg',
    'Pork with Chips / Cassava' => '/dishes/ugandan-pork-chips.jpg',
    'Omelette Combo' => '/dishes/ugandan-rolex.jpg',
    'Chicken Combo' => '/dishes/ugandan-local-chicken.jpg',
    'Pilau with Kachumbali' => '/dishes/chicken-biryani.jpg',
    'Vegetable Pulao' => '/dishes/chicken-biryani.jpg',
    'Chicken & Chips with Coleslaw' => '/dishes/ugandan-local-chicken.jpg',
    'Lusaniya' => '/dishes/ugandan-goat-meat.jpg',
    'Garlic Bread' => '/dish.svg',
    'Small Wood-Fired Pizza' => 'https://images.unsplash.com/photo-1574071317849-3c2f2ed77c4a',
    'Spaghetti Bolognese' => 'https://images.unsplash.com/photo-1551183053-bf91a1d81141',
    'Pasta Primavera' => 'https://images.unsplash.com/photo-1473093295043-cdd812d0e601',
    'Tuscan Chicken Pasta' => 'https://images.unsplash.com/photo-1645112414679-15c18d3f1e2a',
    'Napoli / Pepperoni & Mushroom Pizza' => 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38',
    'Butter Naan / Tandoori Roti' => 'https://images.unsplash.com/photo-1601050690597-df0568f70950',
    'Paneer Tikka Masala' => '/dishes/paneer-tikka-masala.jpg',
    'Tandoori Chicken' => '/dishes/tandoori-chicken.jpg',
    'Chicken Tikka Masala' => '/dishes/chicken-tikka-masala.jpg',
    'Mutton Do Piazza' => '/dishes/mutton-curry.jpg',
    'Chicken / Beef Biryani' => '/dishes/chicken-biryani.jpg',
];
foreach ($dishImages as $name => $image) {
    $updateImage = $db->prepare('UPDATE menu_items SET image=? WHERE name=?');
    $updateImage->execute([$image,$name]);
}
}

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
    } elseif ($resource === 'auth' && ($segments[1] ?? '') === 'me' && $method === 'GET') {
        echo json_encode(['success'=>true,'data'=>requireUser($db)]);
    } elseif ($resource === 'auth' && ($segments[1] ?? '') === 'logout' && $method === 'POST') {
        requireUser($db);
        $token = bearerToken();
        $db->prepare('DELETE FROM auth_tokens WHERE token_hash=?')->execute([hash('sha256', $token)]);
        echo json_encode(['success'=>true]);
    } elseif ($resource === 'dishes' && $method === 'GET') {
        $query = trim((string)($_GET['q'] ?? ''));
        $sql = $db->prepare('SELECT mi.id,mi.restaurant_id,mi.name,mi.description,mi.price,mi.image,mi.category,mi.dietary,mi.sold_out,r.name AS restaurant_name FROM menu_items mi INNER JOIN restaurants r ON r.id=mi.restaurant_id WHERE r.open=1 AND (mi.name LIKE ? OR mi.description LIKE ? OR mi.category LIKE ?) ORDER BY mi.name');
        $pattern = '%' . $query . '%';
        $sql->execute([$pattern,$pattern,$pattern]);
        echo json_encode(['success'=>true,'data'=>$sql->fetchAll(PDO::FETCH_ASSOC)]);
    } elseif ($resource === 'restaurants' && $id && $method === 'GET') {
        $r = $db->prepare('SELECT * FROM restaurants WHERE id=?'); $r->execute([$id]); $restaurant=$r->fetch(PDO::FETCH_ASSOC);
        if (!$restaurant) fail('Restaurant not found',404);
        $m = $db->prepare('SELECT * FROM menu_items WHERE restaurant_id=? ORDER BY category,name'); $m->execute([$id]); $items=$m->fetchAll(PDO::FETCH_ASSOC);
        echo json_encode(['success'=>true,'data'=>['restaurant'=>$restaurant,'items'=>$items]]);
    } elseif ($resource === 'restaurants' && $method === 'GET') {
        $q = strtolower(trim((string)($_GET['q'] ?? '')));
        $cuisine = strtolower(trim((string)($_GET['cuisine'] ?? '')));
        $rows = $db->query('SELECT * FROM restaurants WHERE open=1 ORDER BY rating DESC')->fetchAll(PDO::FETCH_ASSOC);
        $rows = array_values(array_filter($rows, function($r) use ($q,$cuisine) {
            return (!$q || str_contains(strtolower($r['name'].' '.$r['cuisine'].' '.$r['description']), $q))
                && (!$cuisine || strtolower($r['cuisine']) === $cuisine);
        }));
        echo json_encode(['success'=>true,'data'=>$rows]);
    } elseif ($resource === 'restaurants' && $method === 'POST') {
        requireUser($db, ['owner','admin']);
        $sql = $db->prepare('INSERT INTO restaurants (name,cuisine,rating,delivery_fee,delivery_time,distance,image,description) VALUES (?,?,?,?,?,?,?,?)');
        $sql->execute([$body['name'] ?? '',$body['cuisine'] ?? 'Other',0,(int)($body['delivery_fee'] ?? 0),$body['delivery_time'] ?? '30-40 min',$body['distance'] ?? 'New','',$body['description'] ?? '']);
        echo json_encode(['success'=>true,'id'=>(int)$db->lastInsertId()]);
    } elseif ($resource === 'menu' && $method === 'POST') {
        requireUser($db, ['owner','admin']);
        $sql=$db->prepare('INSERT INTO menu_items (restaurant_id,name,description,price,image,category,dietary,sold_out) VALUES (?,?,?,?,?,?,?,?)');
        $sql->execute([(int)$body['restaurant_id'],(string)$body['name'],(string)($body['description'] ?? ''),(int)$body['price'],'',(string)($body['category'] ?? 'Main'),(string)($body['dietary'] ?? ''),(int)($body['sold_out'] ?? 0)]);
        echo json_encode(['success'=>true,'id'=>(int)$db->lastInsertId()]);
    } elseif ($resource === 'menu' && $id && $method === 'PUT') {
        requireUser($db, ['owner','admin']);
        $sql=$db->prepare('UPDATE menu_items SET name=?,description=?,price=?,category=?,dietary=?,sold_out=? WHERE id=?');
        $sql->execute([(string)$body['name'],(string)($body['description'] ?? ''),(int)$body['price'],(string)($body['category'] ?? 'Main'),(string)($body['dietary'] ?? ''),(int)($body['sold_out'] ?? 0),$id]);
        echo json_encode(['success'=>true]);
    } elseif ($resource === 'orders' && $method === 'POST') {
        $authUser = requireUser($db, ['customer']);
        foreach (['restaurant_id','items'] as $key) if (!isset($body[$key])) fail('Missing '.$key);
        $paymentMethod = (string)($body['payment_method'] ?? 'cash');
        if ($paymentMethod !== 'cash' && $paymentMethod !== 'card') {
            $provider = strtolower(trim((string)($body['mobile_provider'] ?? '')));
            $mobileNumber = preg_replace('/\D+/', '', (string)($body['mobile_number'] ?? ''));
            if (!in_array($provider, ['mtn','airtel'], true)) fail('Choose MTN or Airtel Mobile Money');
            if (strlen($mobileNumber) < 9) fail('Enter a valid Mobile Money number');
            if (($body['mobile_money_confirmed'] ?? false) !== true) fail('Mobile Money payment not confirmed');
        }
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
            $sql=$db->prepare('INSERT INTO orders (user_id,restaurant_id,items,total,status,order_type,payment_method,address,phone,instructions) VALUES (?,?,?,?,?,?,?,?,?,?)');
            $sql->execute([(int)$authUser['id'],(int)$body['restaurant_id'],json_encode($normalizedItems),$calculatedTotal,'received',(string)($body['order_type'] ?? 'delivery'),(string)($body['payment_method'] ?? 'cash'),(string)($body['address'] ?? ''),(string)($body['phone'] ?? ''),(string)($body['instructions'] ?? '')]);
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
        $authUser = requireUser($db);
        $where=''; $params=[];
        if ($authUser['role'] === 'customer') { $where='WHERE user_id=?'; $params=[(int)$authUser['id']]; }
        $sql=$db->prepare('SELECT o.*,r.name restaurant_name FROM orders o LEFT JOIN restaurants r ON r.id=o.restaurant_id '.$where.' ORDER BY o.id DESC');
        $sql->execute($params); $rows=$sql->fetchAll(PDO::FETCH_ASSOC);
        foreach($rows as &$r){ $r['items']=json_decode($r['items'],true); }
        echo json_encode(['success'=>true,'data'=>$rows]);
    } elseif ($resource === 'orders' && $id && $method === 'PATCH') {
        requireUser($db, ['owner','admin','rider']);
        $allowed=['received','preparing','ready','out_for_delivery','delivered','cancelled','rejected'];
        $status=(string)($body['status'] ?? '');
        if (!in_array($status,$allowed,true)) fail('Invalid status');
        $sql=$db->prepare('UPDATE orders SET status=? WHERE id=?'); $sql->execute([$status,$id]);
        echo json_encode(['success'=>true,'status'=>$status]);
    } elseif ($resource === 'auth' && ($segments[1] ?? '') === 'register' && $method === 'POST') {
        $allowedRoles=['customer','owner','rider'];
        $name=trim((string)($body['name'] ?? ''));
        $email=strtolower(trim((string)($body['email'] ?? '')));
        $password=(string)($body['password'] ?? '');
        $role=(string)($body['role'] ?? 'customer');
        if ($name === '' || !filter_var($email,FILTER_VALIDATE_EMAIL)) fail('Valid name and email are required');
        if (strlen($password)<8) fail('Password must be at least 8 characters');
        if (!in_array($role,$allowedRoles,true)) fail('Invalid role');
        $check=$db->prepare('SELECT id FROM users WHERE email=?'); $check->execute([$email]);
        if ($check->fetchColumn()) fail('Email already registered',409);
        $status=in_array($role,['owner','rider'],true) ? 'pending' : 'active';
        $sql=$db->prepare('INSERT INTO users (name,email,password,role,phone,status) VALUES (?,?,?,?,?,?)');
        $sql->execute([$name,$email,password_hash($password,PASSWORD_DEFAULT),$role,(string)($body['phone'] ?? ''),$status]);
        $uid=(int)$db->lastInsertId();
        if ($role==='rider') {
            $rider=$db->prepare('INSERT INTO rider_profiles (user_id,vehicle_type,vehicle_plate) VALUES (?,?,?)');
            $rider->execute([$uid,(string)($body['vehicle_type'] ?? ''),(string)($body['vehicle_plate'] ?? '')]);
        }
        $account=['id'=>$uid,'name'=>$name,'email'=>$email,'role'=>$role,'status'=>$status];
        if ($status === 'active') $account['token']=createAuthToken($db,$uid);
        echo json_encode(['success'=>true,'data'=>$account]);
    } elseif ($resource === 'auth' && ($segments[1] ?? '') === 'login' && $method === 'POST') {
        $sql=$db->prepare('SELECT * FROM users WHERE email=?'); $sql->execute([$body['email'] ?? '']); $u=$sql->fetch(PDO::FETCH_ASSOC);
        if (!$u || !password_verify((string)($body['password'] ?? ''),$u['password'])) fail('Invalid credentials',401);
        if (!in_array($u['role'],['customer','owner','admin','rider'],true)) fail('Account role is not supported. Contact the platform administrator.',403);
        if (($u['status'] ?? 'active')==='pending') fail('Account awaiting verification',403);
        if (($u['status'] ?? 'active')==='suspended') fail('Account suspended',403);
        unset($u['password']);
        $u['token']=createAuthToken($db,(int)$u['id']);
        echo json_encode(['success'=>true,'data'=>$u]);
    } elseif ($resource === 'auth' && ($segments[1] ?? '') === 'password' && $method === 'POST') {
        $authUser=requireUser($db);
        $userId=(int)$authUser['id'];
        $currentPassword=(string)($body['current_password'] ?? '');
        $newPassword=(string)($body['new_password'] ?? '');
        if ($currentPassword === '') fail('Enter your current password');
        if (isset($body['user_id']) && (int)$body['user_id'] !== $userId) fail('You are not authorized to update this account',403);
        if (strlen($newPassword) < 8) fail('The new password must be at least 8 characters');
        $sql=$db->prepare('SELECT password FROM users WHERE id=?');
        $sql->execute([$userId]);
        $storedPassword=$sql->fetchColumn();
        if (!$storedPassword || !password_verify($currentPassword,(string)$storedPassword)) fail('Current password is incorrect',401);
        $sql=$db->prepare('UPDATE users SET password=? WHERE id=?');
        $sql->execute([password_hash($newPassword,PASSWORD_DEFAULT),$userId]);
        echo json_encode(['success'=>true,'message'=>'Password updated successfully']);
    } elseif ($resource === 'favorites' && $method === 'GET') {
        $authUser=requireUser($db);
        $userId=(int)$authUser['id'];
        $sql=$db->prepare('SELECT restaurant_id FROM favorites WHERE user_id=?');
        $sql->execute([$userId]);
        echo json_encode(['success'=>true,'data'=>$sql->fetchAll(PDO::FETCH_COLUMN)]);
    } elseif ($resource === 'favorites' && $method === 'POST') {
        $authUser=requireUser($db);
        $sql=$db->prepare('INSERT INTO favorites (user_id,restaurant_id) VALUES (?,?) ON DUPLICATE KEY UPDATE restaurant_id=VALUES(restaurant_id)');
        $sql->execute([(int)$authUser['id'],(int)$body['restaurant_id']]);
        echo json_encode(['success'=>true]);
    } elseif ($resource === 'favorites' && $method === 'DELETE') {
        $authUser=requireUser($db);
        $sql=$db->prepare('DELETE FROM favorites WHERE user_id=? AND restaurant_id=?'); $sql->execute([(int)$authUser['id'],(int)$body['restaurant_id']]); echo json_encode(['success'=>true]);
    } elseif ($resource === 'analytics' && $method === 'GET') {
        requireUser($db, ['owner','admin','rider']);
        $revenue=(int)$db->query('SELECT COALESCE(SUM(total),0) FROM orders')->fetchColumn();
        $orders=(int)$db->query('SELECT COUNT(*) FROM orders')->fetchColumn();
        $users=(int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn();
        $restaurants=(int)$db->query('SELECT COUNT(*) FROM restaurants')->fetchColumn();
        $top=$db->query('SELECT r.name,COUNT(o.id) orders,SUM(o.total) revenue FROM orders o JOIN restaurants r ON r.id=o.restaurant_id GROUP BY r.id ORDER BY orders DESC LIMIT 5')->fetchAll(PDO::FETCH_ASSOC);
        echo json_encode(['success'=>true,'data'=>['revenue'=>$revenue,'orders'=>$orders,'users'=>$users,'restaurants'=>$restaurants,'top'=>$top]]);
    } elseif ($resource === 'users' && $method === 'GET') {
        requireUser($db, ['admin']);
        $rows=$db->query('SELECT id,name,email,role,phone,status,restaurant_id,staff_role FROM users')->fetchAll(PDO::FETCH_ASSOC);
        echo json_encode(['success'=>true,'data'=>$rows]);
    } elseif ($resource === 'users' && $id && $method === 'PATCH') {
        requireUser($db, ['admin']);
        $status=(string)($body['status'] ?? '');
        if (!in_array($status,['active','suspended'],true)) fail('Invalid account status');
        $sql=$db->prepare('SELECT role,status FROM users WHERE id=?');
        $sql->execute([$id]);
        $target=$sql->fetch(PDO::FETCH_ASSOC);
        if (!$target) fail('User not found',404);
        if (!in_array($target['role'],['owner','rider'],true)) fail('Only owner and rider accounts can be approved or rejected',400);
        if ($target['status'] !== 'pending') fail('This account is no longer awaiting approval',409);
        $db->prepare('UPDATE users SET status=? WHERE id=?')->execute([$status,$id]);
        echo json_encode(['success'=>true,'data'=>['id'=>$id,'status'=>$status]]);
    } else {
        fail('Endpoint not found',404);
    }
} catch (Throwable $e) {
    fail($e->getMessage(),500);
}
