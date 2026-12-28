'use strict';

const Menu = require('../models/Menu');

/** GET /api/menu/today — Public */
async function getToday(req, res, next) {
    try {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        const end = new Date();
        end.setHours(23, 59, 59, 999);

        const row = await Menu.findOne({
            date: { $gte: start, $lte: end }
        });
        res.json(row || null);
    } catch (err) {
        next(err);
    }
}

/** GET /api/menu/week — Public (full-week view for display / admin) */
async function getWeek(req, res, next) {
    try {
        const today = new Date();
        const monday = new Date(today);
        monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
        monday.setHours(0, 0, 0, 0);

        // Broaden search by 1 day on each side just in case of TZ shifts in the DB
        const searchStart = new Date(monday);
        searchStart.setDate(monday.getDate() - 1);
        
        const searchEnd = new Date(monday);
        searchEnd.setDate(monday.getDate() + 8);

        const rows = await Menu.find({
            date: { $gte: searchStart, $lt: searchEnd }
        }).sort({ date: 1 });
        res.json(rows);
    } catch (err) {
        next(err);
    }
}

/** GET /api/menu — Admin */
async function getAll(req, res, next) {
    try {
        const rows = await Menu.find().sort({ date: -1 });
        res.json(rows);
    } catch (err) {
        next(err);
    }
}

/** POST /api/menu — Admin (creates or updates existing entry for that date) */
async function create(req, res, next) {
    try {
        const { date, soup, main_course, side_dish, dessert } = req.body;
        const targetDate = new Date(date);
        // Check if an entry already exists for this date (exact or within same local/UTC day)
        const rangeStart = new Date(targetDate.getTime() - 6 * 60 * 60 * 1000);
        const rangeEnd = new Date(targetDate.getTime() + 18 * 60 * 60 * 1000);
        const existing = await Menu.findOne({ date: { $gte: rangeStart, $lte: rangeEnd } });
        if (existing) {
            existing.soup = soup ?? null;
            existing.main_course = main_course ?? null;
            existing.side_dish = side_dish ?? null;
            existing.dessert = dessert ?? null;
            await existing.save();
            return res.json(existing);
        }
        const row = await Menu.create({ date: targetDate, soup, main_course, side_dish, dessert });
        res.status(201).json(row);
    } catch (err) {
        next(err);
    }
}

/** PUT /api/menu/:id — Admin */
async function update(req, res, next) {
    try {
        const { id } = req.params;
        const row = await Menu.findByIdAndUpdate(id, req.body, { new: true });
        if (!row) return res.status(404).json({ error: 'Menu entry not found.' });
        res.json(row);
    } catch (err) {
        next(err);
    }
}

module.exports = { getToday, getWeek, getAll, create, update };
