export const roomFields = {
  code: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80,
  },
  coverUrl: {
    type: String,
    default: '',
    trim: true,
  },
  isPublic: {
    type: Boolean,
    default: true,
  },
  status: {
    type: String,
    enum: ['ACTIVE', 'CLOSED'],
    default: 'ACTIVE',
  },
  hostId: {
    type: String,
    required: true,
  },
  settings: {
    whoCanAdd: {
      type: String,
      enum: ['EVERYONE', 'DJ_ONLY'],
      default: 'EVERYONE',
    },
    skipThresholdPct: {
      type: Number,
      default: 60,
      min: 1,
      max: 100,
    },
  },
  members: [
    {
      _id: false,
      userId: { type: String, required: true },
      name: { type: String, required: true },
      role: { type: String, enum: ['HOST', 'DJ', 'LISTENER'], required: true },
      joinedAt: { type: Number, required: true },
      muted: { type: Boolean, default: false },
    },
  ],
  bannedUserIds: {
    type: [String],
    default: [],
  },
  emptySince: {
    type: Number,
    default: null,
  },
  createdAtMs: {
    type: Number,
    default: () => Date.now(),
  },
};

export function toSafeUser(user) {
  if (!user) return null;
  return {
    id: String(user._id || user.id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export function compileRoomModels(mongooseInstance) {
  const userSchema = new mongooseInstance.Schema(
    {
      name: {
        type: String,
        required: true,
        trim: true,
        minlength: 2,
        maxlength: 50,
      },
      email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
      },
      passwordHash: {
        type: String,
        required: true,
      },
      role: {
        type: String,
        enum: ['USER', 'ADMIN'],
        default: 'USER',
      },
      isBanned: {
        type: Boolean,
        default: false,
      },
      banReason: {
        type: String,
        default: '',
      },
      recentRooms: [
        {
          _id: false,
          code: { type: String, required: true },
          name: { type: String, required: true },
          joinedAt: { type: Number, required: true },
        },
      ],
    },
    { timestamps: true }
  );

  const revokedTokenSchema = new mongooseInstance.Schema(
    {
      jti: {
        type: String,
        required: true,
        unique: true,
      },
      userId: {
        type: String,
        required: true,
      },
      expiresAt: {
        type: Date,
        required: true,
        index: { expires: 0 },
      },
    },
    { timestamps: true }
  );

  const User =
    mongooseInstance.models.User || mongooseInstance.model('User', userSchema);
  const RevokedToken =
    mongooseInstance.models.RevokedToken ||
    mongooseInstance.model('RevokedToken', revokedTokenSchema);

  return { User, RevokedToken };
}
