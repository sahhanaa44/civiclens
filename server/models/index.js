const mongoose = require('mongoose');
const { Schema } = mongoose;
const { CATEGORIES, STATUSES } = require('../config/defaults');

const User = mongoose.model('User', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, select: false },
  seeded: { type: Boolean, default: false, index: true },
  demoRole: { type: String, enum: ['admin', 'officer', 'citizen'] },
  role: { type: String, enum: ['citizen', 'officer', 'admin'], default: 'citizen', index: true },
  status: { type: String, enum: ['active', 'pending', 'inactive', 'rejected'], default: 'active' },
  department: { type: Schema.Types.ObjectId, ref: 'Department' },
  phone: { type: String, trim: true, maxlength: 20 },
  avatar: String,
  lastLoginAt: Date,
}, { timestamps: true }));

const Department = mongoose.model('Department', new Schema({
  name: { type: String, required: true, unique: true },
  code: { type: String, required: true, unique: true },
  categories: [String],
  slaDays: { type: Number, default: 7, min: 1, max: 90 },
  active: { type: Boolean, default: true },
}, { timestamps: true }));

const ImageSub = new Schema({ filename: String, originalName: String, mimetype: String, size: Number, uploadedAt: { type: Date, default: Date.now } }, { _id: false });
const Complaint = mongoose.model('Complaint', new Schema({
  complaintId: { type: String, unique: true, index: true },
  citizen: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 140 },
  description: { type: String, required: true, trim: true, maxlength: 3000 },
  category: { type: String, enum: CATEGORIES, required: true, index: true },
  locationName: { type: String, required: true, trim: true, maxlength: 200 },
  area: { type: String, trim: true, maxlength: 80 },
  lat: { type: Number, required: true, min: -90, max: 90 },
  lon: { type: Number, required: true, min: -180, max: 180 },
  reportedImpact: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  images: [ImageSub],
  classification: {
    category: String, confidence: Number, provider: String, matchedTerms: [String], severityHint: Number, impactHint: String,
    summary: String, fallbackReason: String, userCorrected: { type: Boolean, default: false }, correctedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  imageAnalysis: { available: Boolean, reason: String, category: String, confidence: Number, description: String, severityHint: Number, visibleHazards: [String] },
  duplicate: {
    verdict: { type: String, enum: ['duplicate', 'potential_duplicate', 'no_duplicate'], default: 'no_duplicate' },
    matches: [{ _id: false, complaintId: String, title: String, percent: Number, verdict: String, distanceM: Number, sharedTerms: [String] }],
    reviewed: { type: Boolean, default: false }, decision: String, linkedTo: String, reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' }, reviewedAt: Date,
  },
  priority: {
    score: { type: Number, default: 0 }, level: { type: String, enum: ['Low', 'Medium', 'High', 'Critical', 'Unscored'], default: 'Unscored', index: true },
    explanation: String, contributions: [Schema.Types.Mixed], computedAt: Date,
  },
  risk: { score: { type: Number, default: 0 }, level: { type: String, default: 'Low Risk' }, overdue: { type: Boolean, default: false, index: true }, explanation: String, contributions: [Schema.Types.Mixed], computedAt: Date },
  analysisStatus: { type: String, enum: ['complete', 'pending'], default: 'pending' },
  status: { type: String, enum: STATUSES, default: 'Submitted', index: true },
  department: { type: Schema.Types.ObjectId, ref: 'Department', index: true },
  assignedOfficer: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  assignedAt: Date,
  deadline: Date,
  notes: [{ author: { type: Schema.Types.ObjectId, ref: 'User' }, authorName: String, text: String, action: String, public: { type: Boolean, default: false }, at: { type: Date, default: Date.now } }],
  resolution: { description: String, actionsTaken: String, resolvedAt: Date, resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' }, evidence: [ImageSub] },
  seeded: { type: Boolean, default: false, index: true },
  supporters: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  autoAssigned: { type: Boolean, default: false },
  flags: { overdueNotified: { type: Boolean, default: false }, criticalNotified: { type: Boolean, default: false } },
}, { timestamps: true }));
Complaint.schema.index({ status: 1, createdAt: -1 });
Complaint.schema.index({ lat: 1, lon: 1 });

const Upload = mongoose.model('Upload', new Schema({
  filename: { type: String, unique: true, required: true }, mimetype: String, size: Number, data: { type: Buffer, required: true },
}, { timestamps: true }));

const StatusHistory = mongoose.model('StatusHistory', new Schema({
  complaint: { type: Schema.Types.ObjectId, ref: 'Complaint', index: true, required: true },
  from: String, to: { type: String, required: true }, by: { type: Schema.Types.ObjectId, ref: 'User' }, byName: String, byRole: String,
  note: String, public: { type: Boolean, default: true }, at: { type: Date, default: Date.now },
}));

const Notification = mongoose.model('Notification', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', index: true, required: true },
  type: String, title: String, message: String, complaint: { type: Schema.Types.ObjectId, ref: 'Complaint' }, complaintId: String,
  read: { type: Boolean, default: false }, createdAt: { type: Date, default: Date.now },
}));

const Feedback = mongoose.model('Feedback', new Schema({
  complaint: { type: Schema.Types.ObjectId, ref: 'Complaint', unique: true, required: true },
  citizen: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  rating: { type: Number, min: 1, max: 5, required: true }, comment: { type: String, maxlength: 1000 },
}, { timestamps: true }));

const ActivityLog = mongoose.model('ActivityLog', new Schema({
  actor: { type: Schema.Types.ObjectId, ref: 'User' }, actorName: String, actorRole: String, action: { type: String, index: true },
  entity: String, entityId: String, details: String, ip: String, createdAt: { type: Date, default: Date.now, index: true },
}));

const Setting = mongoose.model('Setting', new Schema({ key: { type: String, unique: true, required: true }, value: Schema.Types.Mixed, updatedBy: { type: Schema.Types.ObjectId, ref: 'User' } }, { timestamps: true }));
const Counter = mongoose.model('Counter', new Schema({ _id: String, seq: { type: Number, default: 0 } }));
const PredictionRecord = mongoose.model('PredictionRecord', new Schema({
  generatedBy: { type: Schema.Types.ObjectId, ref: 'User' }, params: Schema.Types.Mixed, summary: Schema.Types.Mixed, createdAt: { type: Date, default: Date.now },
}));

module.exports = { Upload, User, Department, Complaint, StatusHistory, Notification, Feedback, ActivityLog, Setting, Counter, PredictionRecord };
