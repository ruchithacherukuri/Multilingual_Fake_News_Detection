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
    )

    model = LogisticRegression()
    model.fit(X_train, y_train)

    predictions = model.predict(X_test)
    accuracy = accuracy_score(y_test, predictions)
    report = classification_report(y_test, predictions)
    cm = confusion_matrix(y_test, predictions)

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

with st.form("prediction_form"):
    news = st.text_area("Enter News Text")
    submitted = st.form_submit_button("Analyze")

if submitted:
    transformed = vectorizer.transform([news])
    prediction = model.predict(transformed)[0]
    probability = model.predict_proba(transformed)
    confidence = np.max(probability) * 100

    if prediction == 1:
        st.success("✅ REAL NEWS")
    else:
        st.error("❌ FAKE NEWS")

    st.write(f"Confidence: {confidence:.2f}%")
