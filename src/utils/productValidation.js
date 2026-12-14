function validateProductInput(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return { error: 'Data produk tidak valid' };
    }

    const { name, category, price, stock } = input;
    const description = input.description == null ? null : input.description;
    const imageUrl = input.image_url == null ? '' : input.image_url;

    if (typeof name !== 'string' || !name.trim() || name.trim().length > 150 ||
        typeof category !== 'string' || !category.trim() || category.trim().length > 50) {
        return { error: 'Nama atau kategori produk tidak valid' };
    }
    if (typeof price !== 'number' || !Number.isFinite(price) ||
        price < 0 || price > 9999999999.99 || Math.round(price * 100) !== price * 100) {
        return { error: 'Harga harus berupa angka valid dengan maksimal dua desimal' };
    }
    if (!Number.isSafeInteger(stock) || stock < 0 || stock > 4294967295) {
        return { error: 'Stok harus berupa bilangan bulat tidak negatif' };
    }
    if (description !== null &&
        (typeof description !== 'string' || description.length > 5000)) {
        return { error: 'Deskripsi harus berupa teks maksimal 5000 karakter' };
    }
    if (typeof imageUrl !== 'string' || imageUrl.length > 500) {
        return { error: 'URL gambar tidak valid' };
    }

    const normalizedImageUrl = imageUrl.trim();
    if (normalizedImageUrl) {
        try {
            const parsed = new URL(normalizedImageUrl);
            if (!['http:', 'https:'].includes(parsed.protocol)) {
                return { error: 'URL gambar harus menggunakan HTTP atau HTTPS' };
            }
        } catch {
            return { error: 'URL gambar tidak valid' };
        }
    }

    return {
        value: {
            name: name.trim(),
            category: category.trim(),
            description: description?.trim() || null,
            price,
            stock,
            image_url: normalizedImageUrl || null
        }
    };
}

module.exports = { validateProductInput };
