// Placeholder SVG для демонстрации
const createPlaceholder = (text) => {
    const svg = `<svg width="1000" height="1333" xmlns="http://www.w3.org/2000/svg">
        <defs>
            <linearGradient id="grad${text.replace(/\s/g, '')}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" style="stop-color:#8B0000;stop-opacity:1" />
                <stop offset="100%" style="stop-color:#5C0000;stop-opacity:1" />
            </linearGradient>
        </defs>
        <rect width="1000" height="1333" fill="url(#grad${text.replace(/\s/g, '')})"/>
        <text x="500" y="650" font-family="Arial, sans-serif" font-size="50" font-weight="bold" fill="white" text-anchor="middle">FLEEXSTORE</text>
        <text x="500" y="720" font-family="Arial, sans-serif" font-size="35" fill="rgba(255,255,255,0.9)" text-anchor="middle">${text}</text>
    </svg>`;
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
};

// Состояние приложения
let products = { jeans: [], zipHoodie: [] };
let cart = [];
let currentProduct = null;
let isAdmin = false;
let salesData = [];

// СКРЫТЫЙ ПАРОЛЬ АДМИНА (хеш SHA-256 от "admin123")
const ADMIN_PASSWORD_HASH = "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9";

// Функция хеширования пароля
async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex;
}

// ============================================================
// SUPABASE ИНТЕГРАЦИЯ
// ============================================================

// Проверка доступности Supabase
function waitForSupabase() {
    return new Promise((resolve) => {
        const checkSupabase = setInterval(() => {
            if (window.supabase) {
                clearInterval(checkSupabase);
                resolve();
            }
        }, 100);
    });
}

// Сохранение товаров в Supabase
async function saveProductsToSupabase() {
    try {
        await waitForSupabase();
        
        console.log('💾 Сохранение товаров в Supabase...');
        
        // Удаляем все старые товары
        await window.supabase
            .from('products')
            .delete()
            .neq('id', 0);  // удаляем все записи
        
        // Добавляем товары Jeans
        for (const product of products.jeans) {
            const { error } = await window.supabase
                .from('products')
                .insert([{
                    product_id: product.id,
                    name: product.name,
                    price: product.price,
                    category: 'jeans',
                    images: product.images
                }]);
            
            if (error) throw error;
        }
        
        // Добавляем товары Zip-Hoodie
        for (const product of products.zipHoodie) {
            const { error } = await window.supabase
                .from('products')
                .insert([{
                    product_id: product.id,
                    name: product.name,
                    price: product.price,
                    category: 'zip-hoodie',
                    images: product.images
                }]);
            
            if (error) throw error;
        }
        
        console.log('✅ Товары сохранены в Supabase');
        console.log('📦 Сохранено:', products);
    } catch (error) {
        console.error('❌ ОШИБКА сохранения в Supabase:', error);
        alert('Ошибка сохранения данных: ' + error.message);
    }
}

// Загрузка товаров из Supabase
async function loadProductsFromSupabase() {
    try {
        await waitForSupabase();
        
        const { data, error } = await window.supabase
            .from('products')
            .select('*');
        
        if (error) throw error;
        
        if (data && data.length > 0) {
            products.jeans = [];
            products.zipHoodie = [];
            
            data.forEach(item => {
                const product = {
                    id: item.product_id,
                    name: item.name,
                    price: item.price,
                    category: item.category,
                    images: item.images
                };
                
                if (item.category === 'jeans') {
                    products.jeans.push(product);
                } else if (item.category === 'zip-hoodie') {
                    products.zipHoodie.push(product);
                }
            });
            
            console.log('✅ Товары загружены из Supabase');
            console.log('📦 Загружено:', products);
        } else {
            console.log('📦 Supabase пусто, инициализация...');
            products.jeans = [];
            products.zipHoodie = [];
        }
    } catch (error) {
        console.error('❌ Ошибка загрузки из Supabase:', error);
        products.jeans = [];
        products.zipHoodie = [];
    }
}

// Реал-тайм подписка на изменения товаров
async function subscribeToProducts() {
    try {
        await waitForSupabase();
        
        window.supabase
            .channel('products-changes')
            .on('postgres_changes', 
                { event: '*', schema: 'public', table: 'products' },
                async (payload) => {
                    console.log('🔄 Товары обновлены в реальном времени');
                    await loadProductsFromSupabase();
                    initializeProducts();
                    if (isAdmin) {
                        updateAdminPanel();
                    }
                }
            )
            .subscribe();
        
        console.log('✅ Подписка на обновления товаров активна');
    } catch (error) {
        console.error('Ошибка подписки:', error);
    }
}

// Загрузка изображения в Supabase Storage
async function uploadImageToSupabase(file, productId, imageIndex) {
    try {
        await waitForSupabase();
        
        console.log(`📤 Загрузка изображения ${imageIndex}...`);
        console.log('   - Имя файла:', file.name);
        console.log('   - Размер:', (file.size / 1024 / 1024).toFixed(2), 'MB');
        console.log('   - Тип:', file.type);
        
        const timestamp = Date.now();
        const fileExt = file.name.split('.').pop();
        const fileName = `${productId}_${imageIndex}_${timestamp}.${fileExt}`;
        const filePath = `products/${fileName}`;
        
        console.log('   - Путь в Storage:', filePath);
        console.log('   - Начало загрузки...');
        
        // Загружаем файл в Supabase Storage
        const { data, error } = await window.supabase.storage
            .from('product-images')
            .upload(filePath, file, {
                cacheControl: '3600',
                upsert: false
            });
        
        if (error) throw error;
        
        console.log('   - Загружено в Storage ✓');
        
        // Получаем публичный URL
        const { data: urlData } = window.supabase.storage
            .from('product-images')
            .getPublicUrl(filePath);
        
        const downloadURL = urlData.publicUrl;
        console.log(`   - URL получен ✓`);
        console.log(`   - ${downloadURL.substring(0, 80)}...`);
        
        return downloadURL;
    } catch (error) {
        console.error(`❌ Ошибка загрузки изображения ${imageIndex}:`, error);
        
        if (error.message.includes('already exists')) {
            throw new Error(`Изображение ${imageIndex} уже существует. Попробуйте еще раз.`);
        } else if (error.message.includes('not allowed')) {
            throw new Error(`Нет прав для загрузки изображения ${imageIndex}. Проверьте политики Storage в Supabase!`);
        }
        
        throw error;
    }
}

// Сохранение заказа в Supabase
async function saveSaleToSupabase(saleData) {
    try {
        await waitForSupabase();
        
        const { error } = await window.supabase
            .from('sales')
            .insert([saleData]);
        
        if (error) throw error;
        
        console.log('✅ Заказ сохранен в Supabase:', saleData);
    } catch (error) {
        console.error('❌ Ошибка сохранения заказа:', error);
        throw error;
    }
}

// Загрузка заказов из Supabase
async function loadSalesFromSupabase() {
    try {
        await waitForSupabase();
        
        const { data, error } = await window.supabase
            .from('sales')
            .select('*')
            .order('created_at', { ascending: false });
        
        if (error) throw error;
        
        salesData = data || [];
        console.log('✅ Заказы загружены из Supabase:', salesData);
    } catch (error) {
        console.error('❌ Ошибка загрузки заказов:', error);
        salesData = [];
    }
}

// ============================================================
// МОДАЛЫ И UI
// ============================================================

// ВАЖНО: Открытие модального окна товара
function openProductModal(productId, category) {
    console.log('🔍 Открытие модального окна товара:', productId, category);
    
    // Находим товар
    let product = null;
    if (category === 'jeans') {
        product = products.jeans.find(p => p.id === productId);
    } else if (category === 'zip-hoodie') {
        product = products.zipHoodie.find(p => p.id === productId);
    }
    
    if (!product) {
        console.error('❌ Товар не найден:', productId, category);
        alert('Товар не найден');
        return;
    }
    
    console.log('✅ Товар найден:', product);
    
    currentProduct = product;
    
    // Заполняем модальное окно
    document.getElementById('modalProductName').textContent = product.name;
    document.getElementById('modalProductPrice').textContent = `${product.price}₽`;
    
    // Главное изображение
    const mainImage = document.getElementById('modalMainImage');
    mainImage.src = product.images[0] || createPlaceholder(product.name);
    mainImage.onerror = function() {
        this.src = createPlaceholder(product.name);
    };
    
    // Миниатюры
    const thumbsContainer = document.getElementById('galleryThumbs');
    thumbsContainer.innerHTML = product.images.map((img, index) => `
        <div class="gallery-thumb ${index === 0 ? 'active' : ''}" onclick="changeMainImage('${img}', ${index})">
            <img src="${img}" alt="${product.name}" onerror="this.src='${createPlaceholder(product.name)}'">
        </div>
    `).join('');
    
    // Открываем модал
    document.getElementById('productModal').classList.add('active');
    console.log('✅ Модальное окно открыто');
}

// Смена главного изображения
function changeMainImage(imageUrl, index) {
    const mainImage = document.getElementById('modalMainImage');
    mainImage.src = imageUrl;
    
    // Обновляем активную миниатюру
    document.querySelectorAll('.gallery-thumb').forEach((thumb, i) => {
        if (i === index) {
            thumb.classList.add('active');
        } else {
            thumb.classList.remove('active');
        }
    });
}

// Поиск товаров
function searchProducts(query) {
    const searchResults = document.getElementById('searchResults');
    
    if (query.trim() === '') {
        searchResults.innerHTML = '';
        return;
    }
    
    const allProducts = [...products.jeans, ...products.zipHoodie];
    const filtered = allProducts.filter(p => 
        p.name.toLowerCase().includes(query.toLowerCase())
    );
    
    const placeholder = createPlaceholder('Search');
    
    if (filtered.length === 0) {
        searchResults.innerHTML = '<p style="color: var(--gray-text); padding: 20px;">Ничего не найдено</p>';
    } else {
        searchResults.innerHTML = filtered.map(p => `
            <div class="product-card" onclick="openProductModal(${p.id}, '${p.category}')">
                <img src="${p.images[0]}" alt="${p.name}" class="product-image" onerror="this.src='${placeholder}'">
                <div class="product-card-info">
                    <p class="product-name">${p.name}</p>
                    <p class="product-card-price">${p.price}₽</p>
                </div>
            </div>
        `).join('');
    }
}

// Добавление в корзину
function addToCart() {
    if (!currentProduct) {
        console.error('❌ Товар не выбран');
        return;
    }
    
    console.log('➕ Добавление в корзину:', currentProduct);
    
    // Проверяем, есть ли уже этот товар в корзине
    const existingItem = cart.find(item => item.id === currentProduct.id && item.category === currentProduct.category);
    
    if (existingItem) {
        showNotification('Товар уже в корзине!');
        return;
    }
    
    cart.push({
        id: currentProduct.id,
        name: currentProduct.name,
        price: currentProduct.price,
        image: currentProduct.images[0],
        category: currentProduct.category
    });
    
    console.log('✅ Корзина обновлена:', cart);
    
    updateCart();
    saveCart();
    showNotification('Товар добавлен в корзину!');
    
    document.getElementById('productModal').classList.remove('active');
}

// Удаление из корзины
function removeFromCart(index) {
    console.log('🗑️ Удаление из корзины индекс:', index);
    cart.splice(index, 1);
    updateCart();
    saveCart();
    showNotification('Товар удален из корзины');
}

// Обновление отображения корзины
function updateCart() {
    const cartItems = document.getElementById('cartItems');
    const cartCount = document.getElementById('cartCount');
    const cartTotal = document.getElementById('cartTotal');
    
    cartCount.textContent = cart.length;
    
    const placeholder = createPlaceholder('Cart');
    
    if (cart.length === 0) {
        cartItems.innerHTML = '<p style="color: var(--gray-text); padding: 20px;">Корзина пуста</p>';
        cartTotal.textContent = '0₽';
    } else {
        cartItems.innerHTML = cart.map((item, index) => `
            <div class="cart-item">
                <img src="${item.image}" alt="${item.name}" class="cart-item-image" onerror="this.src='${placeholder}'">
                <div class="cart-item-info">
                    <p class="cart-item-name">${item.name}</p>
                    <p class="cart-item-price">${item.price}₽</p>
                </div>
                <button class="cart-item-remove" onclick="removeFromCart(${index})">×</button>
            </div>
        `).join('');
        
        const total = cart.reduce((sum, item) => sum + item.price, 0);
        cartTotal.textContent = `${total}₽`;
    }
}

// Сохранение корзины в localStorage
function saveCart() {
    localStorage.setItem('fleexstore_cart', JSON.stringify(cart));
}

// Загрузка корзины из localStorage
function loadCart() {
    const savedCart = localStorage.getItem('fleexstore_cart');
    if (savedCart) {
        cart = JSON.parse(savedCart);
        updateCart();
    }
}

// Открытие модала оформления заказа
function openCheckout() {
    if (cart.length === 0) {
        showNotification('Корзина пуста!');
        return;
    }
    
    document.getElementById('cartModal').classList.remove('active');
    document.getElementById('checkoutModal').classList.add('active');
}

// Обработка заказа
async function processOrder(e) {
    e.preventDefault();
    
    const formData = new FormData(e.target);
    const orderData = {
        fullName: formData.get('fullName'),
        telegram: formData.get('telegram'),
        phone: formData.get('phone'),
        measurements: formData.get('measurements'),
        items: cart,
        total: cart.reduce((sum, item) => sum + item.price, 0),
        created_at: new Date().toISOString()
    };
    
    console.log('📋 Оформление заказа:', orderData);
    
    try {
        // Сохраняем в Supabase
        await saveSaleToSupabase(orderData);
        
        // Формируем сообщение для Telegram
        let message = `🛍 НОВЫЙ ЗАКАЗ\n\n`;
        message += `👤 Клиент: ${orderData.fullName}\n`;
        message += `📱 Telegram: ${orderData.telegram}\n`;
        message += `☎️ Телефон: ${orderData.phone}\n`;
        message += `📏 Замеры: ${orderData.measurements}\n\n`;
        message += `📦 Товары:\n`;
        
        orderData.items.forEach((item, index) => {
            message += `${index + 1}. ${item.name} - ${item.price}₽\n`;
        });
        
        message += `\n💰 Итого: ${orderData.total}₽`;
        
        // Отправляем в Telegram через бота
        const telegramBotToken = '8054265014:AAGNvw9sBwMO_HMxZsYQDwNg6qTojMnc6FE';
        const telegramChatId = '6704893113';
        
        const telegramUrl = `https://api.telegram.org/bot${telegramBotToken}/sendMessage`;
        
        await fetch(telegramUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                chat_id: telegramChatId,
                text: message,
                parse_mode: 'HTML'
            })
        });
        
        // Очищаем корзину
        cart = [];
        updateCart();
        saveCart();
        
        // Закрываем модал
        document.getElementById('checkoutModal').classList.remove('active');
        
        // Показываем уведомление
        showNotification('Заказ успешно оформлен! Мы свяжемся с вами в ближайшее время.');
        
        // Очищаем форму
        e.target.reset();
        
    } catch (error) {
        console.error('❌ Ошибка оформления заказа:', error);
        alert('Ошибка оформления заказа. Попробуйте еще раз.');
    }
}

// ============================================================
// УПРАВЛЕНИЕ ТОВАРАМИ
// ============================================================

// Инициализация товаров на странице
function initializeProducts() {
    console.log('🎨 Инициализация отображения товаров');
    console.log('   - Jeans:', products.jeans.length);
    console.log('   - Zip-Hoodie:', products.zipHoodie.length);
    
    const jeansGrid = document.getElementById('jeansGrid');
    const zipHoodieGrid = document.getElementById('zipHoodieGrid');
    
    const placeholder = createPlaceholder('Product');
    
    // Отображаем Jeans
    if (products.jeans.length === 0) {
        jeansGrid.innerHTML = '<p style="color: var(--gray-text); padding: 40px; text-align: center; grid-column: 1/-1;">Товары скоро появятся</p>';
    } else {
        jeansGrid.innerHTML = products.jeans.map(product => `
            <div class="product-card" onclick="openProductModal(${product.id}, 'jeans')">
                <img src="${product.images[0]}" alt="${product.name}" class="product-image" onerror="this.src='${placeholder}'">
                <div class="product-card-info">
                    <p class="product-name">${product.name}</p>
                    <p class="product-card-price">${product.price}₽</p>
                </div>
            </div>
        `).join('');
    }
    
    // Отображаем Zip-Hoodie
    if (products.zipHoodie.length === 0) {
        zipHoodieGrid.innerHTML = '<p style="color: var(--gray-text); padding: 40px; text-align: center; grid-column: 1/-1;">Товары скоро появятся</p>';
    } else {
        zipHoodieGrid.innerHTML = products.zipHoodie.map(product => `
            <div class="product-card" onclick="openProductModal(${product.id}, 'zip-hoodie')">
                <img src="${product.images[0]}" alt="${product.name}" class="product-image" onerror="this.src='${placeholder}'">
                <div class="product-card-info">
                    <p class="product-name">${product.name}</p>
                    <p class="product-card-price">${product.price}₽</p>
                </div>
            </div>
        `).join('');
    }
    
    console.log('✅ Товары отображены на странице');
}

// ============================================================
// АДМИН ПАНЕЛЬ
// ============================================================

// Открытие админ панели
async function openAdminPanel() {
    if (!isAdmin) {
        const password = prompt('Введите пароль администратора:');
        if (!password) return;
        
        const hash = await hashPassword(password);
        if (hash !== ADMIN_PASSWORD_HASH) {
            alert('Неверный пароль!');
            return;
        }
        
        isAdmin = true;
    }
    
    await loadSalesFromSupabase();
    updateAdminPanel();
    document.getElementById('adminPanel').classList.add('active');
}

// Открытие модала добавления товара
function openProductAddModal() {
    document.getElementById('productAddModal').style.display = 'flex';
}

// Закрытие модала добавления товара
function closeProductAddModal() {
    document.getElementById('productAddModal').style.display = 'none';
}

// Добавление нового товара
async function addNewProduct(e) {
    e.preventDefault();
    
    const formData = new FormData(e.target);
    const productName = formData.get('productName');
    const productPrice = parseInt(formData.get('productPrice'));
    const productCategory = formData.get('productCategory');
    const image1 = formData.get('productImage1');
    const image2 = formData.get('productImage2');
    const image3 = formData.get('productImage3');
    
    if (!image1 || !image2 || !image3) {
        alert('Пожалуйста, загрузите все 3 фотографии');
        return;
    }
    
    try {
        console.log('📤 Начало добавления товара:', productName);
        
        const productId = Date.now();
        
        // Загружаем изображения
        console.log('📤 Загрузка изображений в Supabase Storage...');
        const imageUrl1 = await uploadImageToSupabase(image1, productId, 1);
        const imageUrl2 = await uploadImageToSupabase(image2, productId, 2);
        const imageUrl3 = await uploadImageToSupabase(image3, productId, 3);
        
        const newProduct = {
            id: productId,
            name: productName,
            price: productPrice,
            category: productCategory,
            images: [imageUrl1, imageUrl2, imageUrl3]
        };
        
        console.log('✅ Все изображения загружены');
        console.log('💾 Сохранение товара:', newProduct);
        
        // Добавляем товар в локальный массив
        if (productCategory === 'jeans') {
            products.jeans.push(newProduct);
        } else {
            products.zipHoodie.push(newProduct);
        }
        
        // Сохраняем в Supabase
        await saveProductsToSupabase();
        
        // Обновляем UI
        initializeProducts();
        updateAdminPanel();
        
        // Закрываем модал и очищаем форму
        closeProductAddModal();
        e.target.reset();
        
        showNotification('Товар успешно добавлен!');
        console.log('✅ Товар добавлен успешно');
        
    } catch (error) {
        console.error('❌ Ошибка добавления товара:', error);
        alert('Ошибка добавления товара: ' + error.message);
    }
}

// Удаление товара
async function deleteProduct(productId, category) {
    console.log('🗑️ Удаление товара:', productId, category);
    
    if (!confirm('Вы уверены, что хотите удалить этот товар?')) {
        return;
    }
    
    try {
        if (category === 'jeans') {
            products.jeans = products.jeans.filter(p => p.id !== productId);
        } else if (category === 'zip-hoodie') {
            products.zipHoodie = products.zipHoodie.filter(p => p.id !== productId);
        }
        
        await saveProductsToSupabase();
        
        initializeProducts();
        updateAdminPanel();
        
        showNotification('Товар удален');
        console.log('✅ Товар удален');
        
    } catch (error) {
        console.error('❌ Ошибка удаления товара:', error);
        alert('Ошибка удаления товара: ' + error.message);
    }
}

// Обновление админ панели
function updateAdminPanel() {
    console.log('🔄 Обновление админ-панели');
    
    // Статистика продаж
    const statsContainer = document.getElementById('salesStats');
    const totalSales = salesData.reduce((sum, sale) => sum + sale.total, 0);
    
    statsContainer.innerHTML = `
        <div style="background: var(--black); padding: 20px; border-radius: 12px; margin-bottom: 20px;">
            <p style="font-size: 18px; margin-bottom: 10px;">Всего заказов: <strong>${salesData.length}</strong></p>
            <p style="font-size: 18px;">Общая сумма: <strong style="color: var(--primary-red);">${totalSales}₽</strong></p>
        </div>
        ${salesData.length > 0 ? `
            <div style="max-height: 300px; overflow-y: auto;">
                ${salesData.map(sale => `
                    <div style="background: var(--black); padding: 15px; border-radius: 8px; margin-bottom: 10px;">
                        <p><strong>${sale.fullName}</strong></p>
                        <p style="font-size: 14px; color: var(--gray-text);">${sale.telegram} • ${sale.phone}</p>
                        <p style="font-size: 14px; color: var(--gray-text);">Товаров: ${sale.items.length} • ${sale.total}₽</p>
                        <p style="font-size: 12px; color: var(--gray-text);">${new Date(sale.created_at).toLocaleString('ru-RU')}</p>
                    </div>
                `).join('')}
            </div>
        ` : '<p style="color: var(--gray-text);">Заказов пока нет</p>'}
    `;
    
    // Список товаров
    const productsContainer = document.getElementById('adminProductsList');
    const allProducts = [...products.jeans, ...products.zipHoodie];
    
    const placeholder = createPlaceholder('Admin');
    
    productsContainer.innerHTML = allProducts.length > 0 ? allProducts.map(p => {
        return `
        <div style="display: flex; justify-content: space-between; align-items: center; background: var(--black); padding: 15px; border-radius: 8px; margin-top: 15px;">
            <div style="display: flex; align-items: center; gap: 15px;">
                <img src="${p.images[0]}" alt="${p.name}" style="width: 60px; height: 60px; object-fit: cover; border-radius: 8px;" onerror="this.src='${placeholder}'">
                <div>
                    <p><strong>${p.name}</strong></p>
                    <p style="color: var(--primary-red);">${p.price}₽</p>
                    <p style="font-size: 12px; color: var(--gray-text);">${p.category === 'jeans' ? 'Jeans' : 'Zip-Hoodie'}</p>
                </div>
            </div>
            <button class="admin-delete-btn" data-product-id="${p.id}" data-category="${p.category}" style="background: var(--primary-red); border: none; color: white; padding: 8px 16px; border-radius: 6px; cursor: pointer; transition: all 0.3s ease;">Удалить</button>
        </div>
    `}).join('') : '<p style="color: var(--gray-text); padding: 20px;">Нет товаров. Добавьте первый товар через кнопку выше!</p>';
    
    // Добавляем обработчики для кнопок удаления
    const deleteButtons = productsContainer.querySelectorAll('.admin-delete-btn');
    console.log('🔘 Найдено кнопок удаления:', deleteButtons.length);
    
    deleteButtons.forEach(button => {
        button.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            
            const productId = parseInt(this.getAttribute('data-product-id'));
            const category = this.getAttribute('data-category');
            
            console.log('🗑️ Клик по кнопке удаления:', productId, category);
            
            deleteProduct(productId, category);
        });
    });
    
    console.log('✅ Админ-панель обновлена');
}

// ============================================================
// ИНИЦИАЛИЗАЦИЯ
// ============================================================

async function init() {
    console.log('🚀 Инициализация приложения...');
    
    try {
        // Загружаем товары из Supabase
        await loadProductsFromSupabase();
        
        // Отображаем товары
        initializeProducts();
        
        // Подписываемся на изменения
        await subscribeToProducts();
        
        // Загружаем корзину
        loadCart();
        
        console.log('✅ Приложение инициализировано');
        
    } catch (error) {
        console.error('❌ Ошибка инициализации:', error);
    }
}

// ============================================================
// EVENT LISTENERS
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
    console.log('📄 DOM загружен');
    
    // Кнопки модалов
    document.getElementById('searchBtn').addEventListener('click', () => {
        document.getElementById('searchModal').classList.add('active');
    });
    
    document.getElementById('cartBtn').addEventListener('click', () => {
        document.getElementById('cartModal').classList.add('active');
    });
    
    document.getElementById('closeSearch').addEventListener('click', () => {
        document.getElementById('searchModal').classList.remove('active');
    });
    
    document.getElementById('closeCart').addEventListener('click', () => {
        document.getElementById('cartModal').classList.remove('active');
    });
    
    document.getElementById('closeProduct').addEventListener('click', () => {
        document.getElementById('productModal').classList.remove('active');
    });
    
    document.getElementById('closeCheckout').addEventListener('click', () => {
        document.getElementById('checkoutModal').classList.remove('active');
    });
    
    // Поиск
    document.getElementById('searchInput').addEventListener('input', (e) => {
        searchProducts(e.target.value);
    });
    
    // Размеры
    document.getElementById('sizeInfoBtn').addEventListener('click', () => {
        document.getElementById('sizeInfoText').classList.toggle('active');
    });
    
    // Корзина
    document.getElementById('addToCartBtn').addEventListener('click', addToCart);
    document.getElementById('checkoutBtn').addEventListener('click', openCheckout);
    document.getElementById('orderForm').addEventListener('submit', processOrder);
    
    // Админ панель
    document.getElementById('adminLoginBtn').addEventListener('click', openAdminPanel);
    document.getElementById('closeAdmin').addEventListener('click', () => {
        document.getElementById('adminPanel').classList.remove('active');
    });
    document.getElementById('addProductBtn').addEventListener('click', openProductAddModal);
    document.getElementById('closeProductAdd').addEventListener('click', closeProductAddModal);
    document.getElementById('addProductForm').addEventListener('submit', addNewProduct);
    
    // Закрытие модалов по клику вне них
    document.querySelectorAll('.search-modal, .cart-modal, .product-modal, .checkout-modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.classList.remove('active');
            }
        });
    });
    
    // Инициализация
    init();
});

// Уведомления
function showNotification(message) {
    const notification = document.createElement('div');
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        top: 100px;
        right: 20px;
        background: var(--primary-red);
        color: white;
        padding: 15px 25px;
        border-radius: 12px;
        z-index: 10000;
        font-weight: 600;
        box-shadow: 0 10px 30px rgba(139, 0, 0, 0.5);
        animation: slideIn 0.3s ease;
    `;
    
    document.body.appendChild(notification);
    
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// Функция для очистки всех данных Supabase (используйте в консоли браузера)
async function clearAllSupabaseData() {
    if (confirm('Вы уверены? Это удалит ВСЕ товары и заказы из Supabase!')) {
        try {
            await waitForSupabase();
            
            // Удаляем все товары
            await window.supabase
                .from('products')
                .delete()
                .neq('id', 0);
            
            // Удаляем все продажи
            await window.supabase
                .from('sales')
                .delete()
                .neq('id', 0);
            
            localStorage.removeItem('fleexstore_cart');
            
            console.log('🗑️ Все данные удалены из Supabase');
            location.reload();
        } catch (error) {
            console.error('Ошибка очистки:', error);
        }
    }
}

// Функция для проверки состояния Supabase (для отладки)
async function checkSupabaseData() {
    console.log('=== ПРОВЕРКА SUPABASE ===');
    try {
        await waitForSupabase();
        
        const { data: productsData } = await window.supabase
            .from('products')
            .select('*');
        
        const { data: salesData } = await window.supabase
            .from('sales')
            .select('*');
        
        console.log('Supabase подключен:', !!window.supabase);
        console.log('Товары в БД:', productsData?.length || 0);
        console.log('Продажи в БД:', salesData?.length || 0);
        console.log('Данные товаров:', productsData);
        
    } catch (error) {
        console.error('Ошибка проверки:', error);
    }
    
    console.log('Текущие products в памяти:', products);
    console.log('Jeans:', products.jeans.length, 'товаров');
    console.log('Zip-Hoodie:', products.zipHoodie.length, 'товаров');
}

// Добавляем анимации
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from {
            transform: translateX(100%);
            opacity: 0;
        }
        to {
            transform: translateX(0);
            opacity: 1;
        }
    }
    
    @keyframes slideOut {
        from {
            transform: translateX(0);
            opacity: 1;
        }
        to {
            transform: translateX(100%);
            opacity: 0;
        }
    }
`;
document.head.appendChild(style);

// Глобальные функции
window.openProductModal = openProductModal;
window.changeMainImage = changeMainImage;
window.removeFromCart = removeFromCart;
window.deleteProduct = deleteProduct;
window.clearAllSupabaseData = clearAllSupabaseData;
window.checkSupabaseData = checkSupabaseData;

console.log('📚 Доступные команды в консоли:');
console.log('  - checkSupabaseData() - проверить состояние Supabase');
console.log('  - clearAllSupabaseData() - очистить все данные из Supabase');
