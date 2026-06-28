import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

// Define Job Model
export const Job = sequelize.define('Job', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  serial: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
  },
  title: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  date_posted: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  raw_data: {
    type: DataTypes.TEXT, // Store JSON as string
    allowNull: true,
  }
});

// Define Candidate Model
export const Candidate = sequelize.define('Candidate', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  serial: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
  },
  first_name: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  last_name: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  email: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  phone: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  date_applied: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  job_serial: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  resume_text: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  resume_filename: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  raw_data: {
    type: DataTypes.TEXT, // Store JSON as string
    allowNull: true,
  }
});

// Define ScreeningResult Model
export const ScreeningResult = sequelize.define('ScreeningResult', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  candidate_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: Candidate,
      key: 'id',
    },
    onDelete: 'CASCADE',
  },
  score: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: {
      min: 0,
      max: 100,
    }
  },
  summary: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  matching_points: {
    type: DataTypes.TEXT, // Store JSON Array as String
    allowNull: true,
  },
  missing_points: {
    type: DataTypes.TEXT, // Store JSON Array as String
    allowNull: true,
  },
  fit_status: {
    type: DataTypes.STRING, // 'Best Fit', 'Potential Fit', 'Not a Fit'
    allowNull: false,
    defaultValue: 'Not a Fit',
  },
  screened_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
  }
});

// Setup Associations
Job.hasMany(Candidate, { foreignKey: 'job_serial', sourceKey: 'serial', onDelete: 'CASCADE' });
Candidate.belongsTo(Job, { foreignKey: 'job_serial', targetKey: 'serial' });

Candidate.hasOne(ScreeningResult, { foreignKey: 'candidate_id', as: 'screeningResult', onDelete: 'CASCADE' });
ScreeningResult.belongsTo(Candidate, { foreignKey: 'candidate_id' });

export { sequelize };
