const { DataTypes } = require('sequelize');
const sequelize = require('../src/config/db');

const MenuImage = sequelize.define('MenuImage', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  mimeType: {
    type: DataTypes.STRING(50),
    allowNull: false,
    defaultValue: 'image/jpeg',
  },
  data: {
    type: DataTypes.BLOB('long'),
    allowNull: false,
  },
  size: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
}, {
  timestamps: true,
  freezeTableName: true,
  tableName: 'menu_images',
});

module.exports = MenuImage;
