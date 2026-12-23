import pickle

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import streamlit as st
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from sklearn.model_selection import train_test_split


@st.cache_resource
def train_model():
    data = {
        "text": [
            "Government launches new education policy",
            "PM announces new railway project",
            "Free money for everyone without registration",
            "Celebrity found living on Mars",
            "New healthcare scheme introduced",
            "Fake website promises free smartphones",
            "State government starts employment program",
            "Aliens built a city in India",
            "New agricultural subsidy approved",
            "Miracle medicine cures every disease instantly",
        ],
        "label": [1, 1, 0, 0, 1, 0, 1, 0, 1, 0],
    }

    df = pd.DataFrame(data)
    X = df["text"]
    y = df["label"]

    vectorizer = TfidfVectorizer(max_features=5000)
    X_vectorized = vectorizer.fit_transform(X)
    X_train, X_test, y_train, y_test = train_test_split(
        X_vectorized,
        y,
        test_size=0.2,
        random_state=42,
        stratify=y,
    )

    model = LogisticRegression()
    model.fit(X_train, y_train)

    predictions = model.predict(X_test)
    accuracy = accuracy_score(y_test, predictions)
    report = classification_report(
        y_test,
        predictions,
        labels=[0, 1],
        target_names=["Fake", "Real"],
        zero_division=0,
    )
    cm = confusion_matrix(y_test, predictions, labels=[0, 1])

    with open("fake_news_model.pkl", "wb") as model_file:
        pickle.dump(model, model_file)

    with open("vectorizer.pkl", "wb") as vectorizer_file:
        pickle.dump(vectorizer, vectorizer_file)

    return model, vectorizer, accuracy, report, cm


st.set_page_config(page_title="Fake News Detector", page_icon="🔎")
st.title("Fake News Detector")
st.warning(
    "This model was trained on only 10 sample headlines. Treat its predictions "
    "as a demonstration, not a reliable fact-check."
)

model, vectorizer, accuracy, report, cm = train_model()

st.subheader("MODEL RESULTS")
st.write("Accuracy:", round(accuracy * 100, 2), "%")
st.text("Classification Report:\n" + report)

fig, ax = plt.subplots(figsize=(5, 4))
ax.imshow(cm, cmap="Blues")
ax.set_title("Confusion Matrix")
fig.colorbar(ax.images[0], ax=ax)
ax.set_xticks([0, 1])
ax.set_xticklabels(["Fake", "Real"])
ax.set_yticks([0, 1])
ax.set_yticklabels(["Fake", "Real"])

for i in range(len(cm)):
    for j in range(len(cm[0])):
        ax.text(j, i, cm[i][j], ha="center", va="center", color="black")

ax.set_xlabel("Predicted")
ax.set_ylabel("Actual")
st.pyplot(fig)
plt.close(fig)

st.success("Model Saved Successfully!")
st.subheader("FAKE NEWS DETECTOR")

text_tab, image_tab, voice_tab, video_tab = st.tabs(
    ["Text", "Image", "Voice", "Video"]
)


def analyze_text(news):
    news = news.strip()
    if not news:
        st.warning("Please enter or extract news text before analyzing.")
        return

    transformed = vectorizer.transform([news])
    prediction = model.predict(transformed)[0]
    confidence = np.max(model.predict_proba(transformed)) * 100

    if prediction == 1:
        st.success("✅ REAL NEWS")
    else:
        st.error("❌ FAKE NEWS")

    st.write(f"Confidence: {confidence:.2f}%")


def extract_audio_text(audio_bytes, filename="audio.wav"):
    import speech_recognition as sr
    from pydub import AudioSegment

    temp_audio = "uploaded_" + filename
    with open(temp_audio, "wb") as audio_file:
        audio_file.write(audio_bytes)

    audio = AudioSegment.from_file(temp_audio)
    wav_path = temp_audio.rsplit(".", 1)[0] + ".wav"
    audio.export(wav_path, format="wav")

    recognizer = sr.Recognizer()
    with sr.AudioFile(wav_path) as source:
        recording = recognizer.record(source)

    try:
        return recognizer.recognize_google(recording)
    except sr.UnknownValueError:
        return ""
    except sr.RequestError as error:
        raise RuntimeError(
            "Online speech recognition is unavailable: " + str(error)
        )


with text_tab:
    with st.form("prediction_form"):
        news = st.text_area("Enter News Text")
        submitted = st.form_submit_button("Analyze")

    if submitted:
        analyze_text(news)


with image_tab:
    image_file = st.file_uploader(
        "Upload an image",
        type=["jpg", "jpeg", "png", "webp"],
    )

    if image_file:
        from PIL import Image
        import pytesseract

        image = Image.open(image_file).convert("RGB")
        st.image(image, caption="Uploaded image", use_container_width=True)

        if st.button("Extract text and analyze", key="analyze_image"):
            extracted_text = pytesseract.image_to_string(image)
            st.text_area(
                "Extracted text",
                extracted_text,
                height=180,
                key="image_extracted_text",
            )
            analyze_text(extracted_text)


with voice_tab:
    st.caption("Record audio or upload an MP3, WAV, M4A, OGG, or FLAC file.")
    recorded_audio = (
        st.audio_input("Record voice")
        if hasattr(st, "audio_input")
        else None
    )
    uploaded_audio = st.file_uploader(
        "Upload voice audio",
        type=["mp3", "wav", "m4a", "ogg", "flac"],
        key="voice_upload",
    )
    selected_audio = recorded_audio or uploaded_audio

    if selected_audio and st.button("Transcribe and analyze", key="analyze_voice"):
        try:
            extracted_text = extract_audio_text(
                selected_audio.getvalue(),
                getattr(selected_audio, "name", "recording.wav"),
            )
            st.text_area(
                "Transcribed text",
                extracted_text,
                height=180,
                key="voice_transcript",
            )
            analyze_text(extracted_text)
        except Exception as error:
            st.error(str(error))


with video_tab:
    video_file = st.file_uploader(
        "Upload a video",
        type=["mp4", "mov", "mkv", "avi", "webm"],
    )

    if video_file:
        st.video(video_file)

        if st.button("Extract text and analyze", key="analyze_video"):
            import cv2
            import pytesseract
            import tempfile

            try:
                with tempfile.NamedTemporaryFile(
                    suffix=".mp4",
                    delete=False,
                ) as temp_video:
                    temp_video.write(video_file.getvalue())
                    temp_video_path = temp_video.name

                capture = cv2.VideoCapture(temp_video_path)
                frame_rate = capture.get(cv2.CAP_PROP_FPS)
                frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
                duration = frame_count / frame_rate if frame_rate else 0

                frame_text = []
                timestamps = sorted(set(
                    min(duration * fraction, duration)
                    for fraction in [0.1, 0.3, 0.5, 0.7, 0.9]
                ))

                for timestamp in timestamps:
                    capture.set(cv2.CAP_PROP_POS_MSEC, timestamp * 1000)
                    success, frame = capture.read()
                    if success:
                        text = pytesseract.image_to_string(frame)
                        if text.strip():
                            frame_text.append(text.strip())
                capture.release()

                try:
                    extracted_text = extract_audio_text(
                        video_file.getvalue(),
                        video_file.name,
                    )
                except Exception:
                    extracted_text = ""

                combined_text = "\n".join(
                    dict.fromkeys(frame_text + ([extracted_text] if extracted_text else []))
                )
                st.text_area(
                    "Extracted text",
                    combined_text,
                    height=180,
                    key="video_extracted_text",
                )
                analyze_text(combined_text)
            except Exception as error:
                st.error("Could not process the video: " + str(error))
